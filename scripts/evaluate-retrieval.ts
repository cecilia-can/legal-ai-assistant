import "dotenv/config";

import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { relative, resolve } from "node:path";
import { prisma } from "../lib/db";
import { allEvidenceLabels, evaluateCase, evaluationDatasetSchema, evaluationSplitSchema, matchesEvidence, selectEvaluationCases, summarizeEvaluations, type CaseEvaluation, type EvaluationCase } from "../lib/rag/evaluation";
import { getEmbeddingConfig, getRetrievalConfig } from "../lib/rag/config";
import { verifyEvidenceSupport, type EvidenceVerification } from "../lib/rag/evidence-verifier";
import { retrieveWithDiagnostics, type RetrievalMode } from "../lib/rag/hybrid";
import { RERANK_VERSION, RERANK_WEIGHTS } from "../lib/rag/rank";

function option(args: string[], name: string) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} 需要一个值。`);
  return value;
}

function nonNegativeIntegerOption(args: string[], name: string, fallback = 0) {
  const value = option(args, name);
  if (value === undefined) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 60_000) throw new Error(`${name} 必须是 0 到 60000 的整数。`);
  return parsed;
}

function verifierSummary(rows: Array<CaseEvaluation & { evidenceVerification?: EvidenceVerification }>) {
  const verified = rows.filter((row) => row.evidenceVerification);
  const resolved = verified.filter((row) => row.evidenceVerification?.decision !== "indeterminate");
  const positives = resolved.filter((row) => row.expectedCount > 0);
  const noAnswers = resolved.filter((row) => row.expectedCount === 0);
  return {
    attempted: verified.length,
    resolved: resolved.length,
    indeterminate: verified.length - resolved.length,
    decisionCounts: Object.fromEntries(["supported", "insufficient-evidence", "indeterminate"].map((decision) => [decision, verified.filter((row) => row.evidenceVerification?.decision === decision).length])),
    resolvedPositiveSupportRate: { numerator: positives.filter((row) => row.evidenceVerification?.decision === "supported").length, denominator: positives.length },
    resolvedNoAnswerRejectionRate: { numerator: noAnswers.filter((row) => row.evidenceVerification?.decision === "insufficient-evidence").length, denominator: noAnswers.length },
  };
}

async function availableLabels(testCase: EvaluationCase, userId: string) {
  const labels = allEvidenceLabels(testCase);
  const documents = await prisma.document.findMany({
    where: {
      sourceIdentifier: { in: labels.map((label) => label.sourceIdentifier) },
      ...(testCase.knowledgeBaseId ? { knowledgeBaseId: testCase.knowledgeBaseId } : {}),
      knowledgeBase: { OR: [{ scope: "system" }, { ownerId: userId }] },
    },
    select: {
      sourceIdentifier: true, extractionMethod: true, reviewedNormalizedHash: true, normalizedContentHash: true,
      chunkSets: { where: { status: "active" }, select: { normalizedContentHash: true, chunks: { select: { id: true, sectionPath: true, locator: true } } } },
    },
  });
  return labels.map((label) => documents.some((document) =>
    (document.extractionMethod !== "ocr" || document.reviewedNormalizedHash === document.normalizedContentHash) &&
    document.chunkSets.some((set) => set.normalizedContentHash === document.normalizedContentHash && set.chunks.some((chunk) => matchesEvidence({ chunkId: chunk.id, sectionPath: chunk.sectionPath, locator: chunk.locator, sourceIdentifier: document.sourceIdentifier }, label))),
  ));
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log("用法：tsx scripts/evaluate-retrieval.ts --user-id <id> [--mode vector|hybrid|rerank] [--dataset <路径>] [--split development|holdout] [--output <路径>] [--top-k <1..20>] [--verify-evidence] [--inter-request-delay-ms <0..60000>]");
    return;
  }
  const userId = option(args, "--user-id");
  if (!userId) throw new Error("必须提供 --user-id；评测只读取该用户获准访问的资料。");
  const datasetPath = resolve(option(args, "--dataset") ?? "data/retrieval-evaluation/v1.json");
  const dataset = evaluationDatasetSchema.parse(JSON.parse(await readFile(datasetPath, "utf8")));
  const splitValue = option(args, "--split");
  const split = splitValue === undefined ? undefined : evaluationSplitSchema.parse(splitValue);
  const cases = selectEvaluationCases(dataset.cases, split);
  if (!cases.length) throw new Error(`评测集不包含 ${split ?? "指定"} 分组的题目。`);
  if (args.includes("--validate-labels")) {
    const labels = await Promise.all(cases.map(async (testCase) => ({ id: testCase.id, available: await availableLabels(testCase, userId) })));
    console.log(JSON.stringify(labels, null, 2));
    if (labels.some((item) => item.available.some((valid) => !valid))) process.exitCode = 1;
    return;
  }
  const topK = Number(option(args, "--top-k") ?? getRetrievalConfig().topK);
  if (!Number.isInteger(topK) || topK < 1 || topK > 20) throw new Error("--top-k 必须是 1 到 20 的整数。");
  const mode = option(args, "--mode") ?? "vector";
  if (!["vector", "hybrid", "rerank"].includes(mode)) throw new Error("--mode 仅支持 vector、hybrid 或 rerank。");
  const activeSets = await prisma.documentChunkSet.findMany({
    where: { status: "active", document: { knowledgeBase: { OR: [{ scope: "system" }, { ownerId: userId }] } } },
    select: { id: true, strategyVersion: true, normalizedContentHash: true },
    orderBy: { id: "asc" },
  });
  const corpusFingerprint = createHash("sha256").update(JSON.stringify(activeSets)).digest("hex");
  const verifyEvidence = args.includes("--verify-evidence");
  const interRequestDelayMs = nonNegativeIntegerOption(args, "--inter-request-delay-ms");
  const retrievalConfig = getRetrievalConfig();
  const rows: Array<CaseEvaluation & { evidenceVerification?: EvidenceVerification }> = [];
  for (const testCase of cases) {
    const labels = await availableLabels(testCase, userId);
    const start = performance.now();
    try {
      const { results, evidenceCandidates, diagnostics } = await retrieveWithDiagnostics({
        userId, query: testCase.query, knowledgeBaseId: testCase.knowledgeBaseId, category: testCase.category, limit: topK,
        ...(verifyEvidence ? { evidenceCandidateLimit: retrievalConfig.candidatePool } : {}),
      }, mode as RetrievalMode);
      const evidenceVerification = verifyEvidence
        ? await verifyEvidenceSupport(testCase.query, evidenceCandidates, retrievalConfig)
        : undefined;
      const acceptedResults = evidenceVerification && evidenceVerification.decision !== "supported" ? [] : results;
      rows.push({
        ...evaluateCase({ testCase, hits: acceptedResults, availableLabels: labels, latencyMs: Math.round(performance.now() - start), stageMs: diagnostics.stageMs }),
        degradation: diagnostics.degradation,
        ...(evidenceVerification ? { evidenceVerification } : {}),
        retrieved: results.map((result) => ({ sourceIdentifier: result.sourceIdentifier, sectionPath: result.sectionPath, similarity: result.similarity, vectorRank: diagnostics.candidates.find((item) => item.chunkId === result.chunkId)?.vectorRank ?? null, keywordRank: diagnostics.candidates.find((item) => item.chunkId === result.chunkId)?.keywordRank ?? null })),
      });
    } catch (error) {
      rows.push({ ...evaluateCase({ testCase, hits: [], availableLabels: labels, latencyMs: Math.round(performance.now() - start) }), failure: error instanceof Error ? error.name : "unknown" });
    }
    if (interRequestDelayMs > 0 && testCase !== cases.at(-1)) await new Promise((resolve) => setTimeout(resolve, interRequestDelayMs));
  }
  const report = {
    dataset: { version: dataset.version, path: relative(process.cwd(), datasetPath).replaceAll("\\", "/"), count: cases.length, totalCount: dataset.cases.length, split: split ?? "all" },
    run: { at: new Date().toISOString(), mode, topK, embeddingModel: getEmbeddingConfig().model, dimensions: getEmbeddingConfig().dimensions, retrieval: retrievalConfig, evidenceVerifierEnabledForEvaluation: verifyEvidence, interRequestDelayMs, rankingVersion: RERANK_VERSION, rankingWeights: RERANK_WEIGHTS, activeChunkSetCount: activeSets.length, corpusFingerprint },
    summary: summarizeEvaluations(rows),
    byKind: Object.fromEntries(["statute", "case", "contract", "no-answer"].map((kind) => [kind, summarizeEvaluations(rows.filter((row) => row.kind === kind))])),
    ...(verifyEvidence ? { evidenceVerifier: verifierSummary(rows) } : {}),
    cases: rows,
  };
  const output = option(args, "--output");
  if (output) await writeFile(resolve(output), `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
