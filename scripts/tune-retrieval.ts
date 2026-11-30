import "dotenv/config";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { prisma } from "../lib/db";
import { allEvidenceLabels, evaluateCase, evaluationDatasetSchema, matchesEvidence, selectEvaluationCases, summarizeEvaluations, type EvaluationCase } from "../lib/rag/evaluation";
import { retrieveWithDiagnostics } from "../lib/rag/hybrid";
import { RERANK_WEIGHTS, replayCandidates, type OfflineRetrievalTuning, type RankedCandidate } from "../lib/rag/rank";
import { assertDevelopmentSplit, recommendTuning } from "../lib/rag/tuning";
import { assessRetrievalConfidence } from "../lib/rag/confidence";

const MAX_CANDIDATE_POOL = 30;
const TOP_K = 5;

function option(args: string[], name: string) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} 需要一个值。`);
  return value;
}

async function availableLabels(testCase: EvaluationCase, userId: string) {
  const labels = allEvidenceLabels(testCase);
  if (!labels.length) return [];
  const documents = await prisma.document.findMany({
    where: { sourceIdentifier: { in: labels.map((label) => label.sourceIdentifier) }, ...(testCase.knowledgeBaseId ? { knowledgeBaseId: testCase.knowledgeBaseId } : {}), knowledgeBase: { OR: [{ scope: "system" }, { ownerId: userId }] } },
    select: { sourceIdentifier: true, extractionMethod: true, reviewedNormalizedHash: true, normalizedContentHash: true, chunkSets: { where: { status: "active" }, select: { normalizedContentHash: true, chunks: { select: { id: true, sectionPath: true, locator: true } } } } },
  });
  return labels.map((label) => documents.some((document) =>
    (document.extractionMethod !== "ocr" || document.reviewedNormalizedHash === document.normalizedContentHash) &&
    document.chunkSets.some((set) => set.normalizedContentHash === document.normalizedContentHash && set.chunks.some((chunk) => matchesEvidence({ chunkId: chunk.id, sectionPath: chunk.sectionPath, locator: chunk.locator, sourceIdentifier: document.sourceIdentifier }, label))),
  ));
}

type CapturedCase = { testCase: EvaluationCase; available: boolean[]; candidates: RankedCandidate[]; latencyMs: number; stageMs: Record<string, number>; failure?: string };
type ConfidenceTuning = { enabled: boolean; minVector: number; minKeyword: number; minLexicalCoverage: number; minDistinctiveCoverage: number; minDistinctiveSpanCount: number; minTopicAnchorCoverage: number; requireAgreement: boolean };
type TuningPreset = OfflineRetrievalTuning & { id: string; weightPreset: string; confidence: ConfidenceTuning };

/**
 * A body-free explanation for a positive case that did not hit its core
 * evidence in the final Top-K.  Keeping this in the offline report lets us
 * distinguish retrieval, filtering, ranking and refusal-gate failures
 * without exporting private chunk text.
 */
function diagnoseCoreMiss(item: CapturedCase, ranked: RankedCandidate[], confidence: ReturnType<typeof assessRetrievalConfidence>) {
  const matchesCore = (candidate: RankedCandidate) => item.testCase.expected.some((label) => matchesEvidence(candidate, label));
  const rawMatches = item.candidates.filter(matchesCore);
  const rankedMatches = ranked.map((candidate, index) => ({ candidate, rank: index + 1 })).filter(({ candidate }) => matchesCore(candidate));
  const topCandidates = ranked.slice(0, TOP_K).map((candidate, index) => ({
    rank: index + 1,
    sourceIdentifier: candidate.sourceIdentifier,
    sectionPath: candidate.sectionPath,
    vectorRank: candidate.vectorRank,
    keywordRank: candidate.keywordRank,
  }));
  const expectedCandidates = rankedMatches.map(({ candidate, rank }) => ({
    rank,
    sourceIdentifier: candidate.sourceIdentifier,
    sectionPath: candidate.sectionPath,
    vectorRank: candidate.vectorRank,
    keywordRank: candidate.keywordRank,
  }));
  const failureStage = rawMatches.length === 0
    ? "not-in-candidate-pool"
    : rankedMatches.length === 0
      ? "filtered-before-ranking"
      : confidence.decision === "insufficient-evidence" && rankedMatches.some(({ rank }) => rank <= TOP_K)
        ? "rejected-by-confidence-gate"
        : rankedMatches.every(({ rank }) => rank > TOP_K)
          ? "ranked-below-top-k"
          : "unclassified";
  return { failureStage, rawExpectedCandidateCount: rawMatches.length, expectedCandidates, topCandidates };
}

function diagnoseNoAnswer(item: CapturedCase, ranked: RankedCandidate[], confidence: ReturnType<typeof assessRetrievalConfidence>) {
  return {
    id: item.testCase.id,
    query: item.testCase.query,
    confidence,
    topCandidates: ranked.slice(0, TOP_K).map((candidate, index) => ({
      rank: index + 1,
      sourceIdentifier: candidate.sourceIdentifier,
      sectionPath: candidate.sectionPath,
      vectorRank: candidate.vectorRank,
      keywordRank: candidate.keywordRank,
    })),
  };
}

function presets(): TuningPreset[] {
  // Rank parameters were selected in the preceding development sweep.  Keep
  // them fixed while calibrating refusal gates; a full Cartesian product makes
  // the local reranker re-tokenize long legal chunks hundreds of times without
  // adding a useful experimental comparison.
  const base = { candidatePool: 10, minKeywordSimilarity: 0.4, minVectorOnlySimilarity: 0.55, rrfK: 100, rerankWeights: RERANK_WEIGHTS, weightPreset: "balanced" };
  // The expanded OOD development set needs more than the original five
  // hand-picked gates.  These are still a bounded, explainable sweep: each
  // query is embedded once, then all combinations replay locally.
  const confidencePresets: ConfidenceTuning[] = [
    { enabled: false, minVector: 0.6, minKeyword: 0.4, minLexicalCoverage: 0, minDistinctiveCoverage: 0, minDistinctiveSpanCount: 0, minTopicAnchorCoverage: 0, requireAgreement: false },
    ...[0.6, 0.65].flatMap((minVector) =>
      [0.4, 0.5].flatMap((minKeyword) =>
        [
          { minLexicalCoverage: 0.1, minDistinctiveCoverage: 0.15, minDistinctiveSpanCount: 1 },
          { minLexicalCoverage: 0.15, minDistinctiveCoverage: 0.2, minDistinctiveSpanCount: 1 },
          { minLexicalCoverage: 0.2, minDistinctiveCoverage: 0.2, minDistinctiveSpanCount: 1 },
          { minLexicalCoverage: 0.15, minDistinctiveCoverage: 0.3, minDistinctiveSpanCount: 2 },
          { minLexicalCoverage: 0.2, minDistinctiveCoverage: 0.3, minDistinctiveSpanCount: 2 },
          { minLexicalCoverage: 0.25, minDistinctiveCoverage: 0.35, minDistinctiveSpanCount: 2 },
        ].flatMap((gate) => [0, 1].map((minTopicAnchorCoverage) => ({ enabled: true, minVector, minKeyword, minTopicAnchorCoverage, requireAgreement: false, ...gate }))),
      ),
    ),
  ];
  return confidencePresets.map((confidence) => {
    const gate = confidence.enabled ? `gate-v${confidence.minVector}-k${confidence.minKeyword}-lex${confidence.minLexicalCoverage}-distinct${confidence.minDistinctiveCoverage}-spans${confidence.minDistinctiveSpanCount}-anchor${confidence.minTopicAnchorCoverage}${confidence.requireAgreement ? "-agree" : ""}` : "gate-off";
    return { id: `pool${base.candidatePool}-keyword${base.minKeywordSimilarity}-rrf${base.rrfK}-${base.weightPreset}-${gate}`, ...base, confidence };
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log("用法：tsx scripts/tune-retrieval.ts --user-id <id> --split development [--dataset <路径>] [--output <路径>]。仅允许开发集；每题只检索一次后在本地重放。");
    return;
  }
  const userId = option(args, "--user-id");
  if (!userId) throw new Error("必须提供 --user-id。");
  assertDevelopmentSplit(option(args, "--split"));
  const datasetPath = resolve(option(args, "--dataset") ?? "data/retrieval-evaluation/real-buy-sale-contract-v2.json");
  const dataset = evaluationDatasetSchema.parse(JSON.parse(await readFile(datasetPath, "utf8")));
  const cases = selectEvaluationCases(dataset.cases, "development");
  if (!cases.length) throw new Error("数据集不包含开发集题目。");
  const captured: CapturedCase[] = [];
  for (const testCase of cases) {
    const available = await availableLabels(testCase, userId);
    const start = performance.now();
    try {
      const response = await retrieveWithDiagnostics({ userId, query: testCase.query, knowledgeBaseId: testCase.knowledgeBaseId, category: testCase.category, limit: TOP_K }, "rerank", { candidatePool: MAX_CANDIDATE_POOL, minKeywordSimilarity: 0, minVectorOnlySimilarity: 0, rrfK: 60, rerankWeights: RERANK_WEIGHTS });
      captured.push({ testCase, available, candidates: response.diagnostics.candidates, latencyMs: Math.round(performance.now() - start), stageMs: response.diagnostics.stageMs });
    } catch (error) {
      captured.push({ testCase, available, candidates: [], latencyMs: Math.round(performance.now() - start), stageMs: {}, failure: error instanceof Error ? error.name : "unknown" });
    }
  }
  const reports = presets().map((config) => {
    const ranking = captured.map((item) => item.failure ? [] : replayCandidates(item.testCase.query, item.candidates, config, "rerank"));
    const rowsFor = (topK: number) => captured.map((item, index) => {
      const decision = assessRetrievalConfidence(item.testCase.query, ranking[index].slice(0, TOP_K), {
        confidenceGateEnabled: config.confidence.enabled,
        minEvidenceVectorSimilarity: config.confidence.minVector,
        minEvidenceKeywordSimilarity: config.confidence.minKeyword,
        minEvidenceLexicalCoverage: config.confidence.minLexicalCoverage,
        minEvidenceDistinctiveCoverage: config.confidence.minDistinctiveCoverage,
        minEvidenceDistinctiveSpanCount: config.confidence.minDistinctiveSpanCount,
        minEvidenceTopicAnchorCoverage: config.confidence.minTopicAnchorCoverage,
        requireEvidenceChannelAgreement: config.confidence.requireAgreement,
      });
      const hits = decision.decision === "accepted" ? ranking[index].slice(0, topK) : [];
      return { ...evaluateCase({ testCase: item.testCase, hits, availableLabels: item.available, latencyMs: item.latencyMs, stageMs: item.stageMs }), confidence: decision, ...(item.failure ? { failure: item.failure } : {}) };
    });
    const metricsAtK = Object.fromEntries([1, 3, 5].map((topK) => [topK, summarizeEvaluations(rowsFor(topK))]));
    const rows = rowsFor(TOP_K);
    const missDiagnostics = rows.flatMap((row, index) =>
      row.kind === "no-answer" || row.matchedCount > 0 || row.failure
        ? []
        : [{
          id: row.id,
          kind: row.kind,
          query: captured[index]!.testCase.query,
          confidence: row.confidence,
          ...diagnoseCoreMiss(captured[index]!, ranking[index]!, row.confidence),
        }],
    );
    const noAnswerDiagnostics = rows.flatMap((row, index) =>
      row.kind !== "no-answer" || row.failure
        ? []
        : [diagnoseNoAnswer(captured[index]!, ranking[index]!, row.confidence)],
    );
    return { id: config.id, config, summary: metricsAtK[TOP_K]!, metricsAtK, byKind: Object.fromEntries(["statute", "case", "contract", "no-answer"].map((kind) => [kind, summarizeEvaluations(rows.filter((row) => row.kind === kind))])), cases: rows, missDiagnostics, noAnswerDiagnostics };
  });
  const baseline = reports.find((report) => report.config.confidence.enabled === false);
  const baselineRecallAtK = baseline?.summary.recallAtK.value ?? null;
  const maxRecallDrop = 0.05;
  const minimumNoAnswerAccuracy = 0.8;
  const minimumRecallAtK = baselineRecallAtK === null ? undefined : Math.max(0, baselineRecallAtK - maxRecallDrop);
  const recommendation = recommendTuning(reports, { minimumRecallAtK, minimumNoAnswerAccuracy });
  const report = {
    dataset: { version: dataset.version, path: relative(process.cwd(), datasetPath).replaceAll("\\", "/"), split: "development", count: cases.length },
    method: { maxCandidatePool: MAX_CANDIDATE_POOL, topK: TOP_K, parameterCombinations: reports.length, providerRetrievals: captured.length, note: "每个开发题仅检索一次；使用上一轮选定的排序参数，仅在本地重放拒答门槛。" },
    selectionPolicy: { baselineConfigId: baseline?.id ?? null, baselineRecallAtK, maxRecallDrop, minimumRecallAtK: minimumRecallAtK ?? null, minimumNoAnswerAccuracy },
    recommendation: recommendation && { id: recommendation.id, config: recommendation.config, summary: recommendation.summary, byKind: (recommendation as (typeof reports)[number]).byKind, cases: recommendation.cases, missDiagnostics: (recommendation as (typeof reports)[number]).missDiagnostics, noAnswerDiagnostics: (recommendation as (typeof reports)[number]).noAnswerDiagnostics },
    configurations: reports.map(({ cases, missDiagnostics, noAnswerDiagnostics, ...rest }) => ({
      ...rest,
      missDiagnostics,
      noAnswerDiagnostics,
      noAnswerDecisions: cases.filter((item) => item.kind === "no-answer").map((item) => ({ id: item.id, returnedCount: item.returnedCount, confidence: item.confidence })),
      rejectedPositiveDecisions: cases.filter((item) => item.kind !== "no-answer" && item.returnedCount === 0).map((item) => ({ id: item.id, confidence: item.confidence })),
    })),
    capture: captured.map((item) => ({ id: item.testCase.id, candidateCount: item.candidates.length, latencyMs: item.latencyMs, failure: item.failure ?? null })),
  };
  const output = resolve(option(args, "--output") ?? "data/retrieval-evaluation/reports/retrieval-tuning-development.json");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
  console.log(JSON.stringify({ output: relative(process.cwd(), output).replaceAll("\\", "/"), recommendation: report.recommendation, configurations: reports.length }, null, 2));
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
