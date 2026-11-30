import { getRetrievalConfig, type RetrievalConfig } from "./config";
import { assessRetrievalConfidence, type RetrievalConfidence } from "./confidence";
import { assertKnowledgeBaseAccess } from "./access";
import { retrieveKeywordChunks } from "./keyword";
import { fuseCandidates, replayCandidates, rerankCandidates, type RankedCandidate, type RerankWeights } from "./rank";
import { retrieveRelevantChunks as retrieveVectorChunks, type RetrievalQuery, type RetrievalResult } from "./retrieval-db";

export type RetrievalMode = "vector" | "hybrid" | "rerank";
export type RetrievalTuningOverrides = Partial<Pick<RetrievalConfig, "candidatePool" | "minVectorOnlySimilarity" | "minKeywordSimilarity">> & {
  rrfK?: number;
  rerankWeights?: RerankWeights;
};
export type RetrievalDiagnostics = {
  mode: RetrievalMode;
  stageMs: Record<string, number>;
  degradation: string[];
  vectorCount: number;
  keywordCount: number;
  candidates: RankedCandidate[];
  confidence: RetrievalConfidence;
};

const elapsed = (start: number) => Math.round(performance.now() - start);

export async function retrieveWithDiagnostics(input: RetrievalQuery, modeOverride?: RetrievalMode, tuning: RetrievalTuningOverrides = {}): Promise<{ results: RetrievalResult[]; evidenceCandidates: RetrievalResult[]; diagnostics: RetrievalDiagnostics }> {
  const config = { ...getRetrievalConfig(), ...tuning };
  const mode = modeOverride ?? config.mode ?? "vector";
  const limit = Math.min(Math.max(input.limit ?? config.topK, 1), 20);
  const evidenceLimit = Math.min(Math.max(input.evidenceCandidateLimit ?? limit, limit), 20);
  const stageMs: Record<string, number> = {};
  const degradation: string[] = [];
  const pool = Math.min(Math.max(config.candidatePool ?? 20, evidenceLimit), 40);
  if (input.knowledgeBaseId) await assertKnowledgeBaseAccess(input.userId, input.knowledgeBaseId);
  const timed = async <T>(name: string, operation: () => Promise<T>) => {
    const start = performance.now();
    try { return await operation(); }
    finally { stageMs[name] = elapsed(start); }
  };
  if (mode === "vector") {
    const vector = await timed("vector", () => retrieveVectorChunks({ ...input, limit: evidenceLimit }));
    const candidates = fuseCandidates(vector, [], tuning.rrfK ?? config.rrfK);
    return {
      results: vector.slice(0, limit),
      evidenceCandidates: vector.slice(0, evidenceLimit),
      diagnostics: { mode, stageMs, degradation, vectorCount: vector.length, keywordCount: 0, candidates, confidence: assessRetrievalConfidence(input.query, candidates.slice(0, limit), config) },
    };
  }
  const [vectorOutcome, keywordOutcome] = await Promise.allSettled([
    timed("vector", () => retrieveVectorChunks({ ...input, limit: pool })),
    // Keep the complete bounded keyword pool. The configured threshold is
    // applied in replayCandidates, which also makes offline tuning faithful.
    timed("keyword", () => retrieveKeywordChunks({ ...input, limit: pool }, { minSimilarity: 0 })),
  ]);
  if (vectorOutcome.status === "rejected") degradation.push("向量检索不可用");
  if (keywordOutcome.status === "rejected") degradation.push("关键词检索不可用");
  if (vectorOutcome.status === "rejected" && keywordOutcome.status === "rejected") throw new Error("向量和关键词检索均不可用。");
  const vector = vectorOutcome.status === "fulfilled" ? vectorOutcome.value : [];
  const keyword = keywordOutcome.status === "fulfilled" ? keywordOutcome.value : [];
  const fusionStart = performance.now();
  const candidates = fuseCandidates(vector, keyword, tuning.rrfK ?? config.rrfK);
  const replayTuning = {
    candidatePool: pool,
    minVectorOnlySimilarity: config.minVectorOnlySimilarity ?? 0.55,
    minKeywordSimilarity: config.minKeywordSimilarity ?? 0,
    rrfK: tuning.rrfK ?? config.rrfK,
    rerankWeights: tuning.rerankWeights ?? { fusion: 60, lexical: 0.8, article: 0.8, structure: 0.7, vector: 0.2 },
  };
  let ranked: RankedCandidate[];
  if (mode === "rerank") {
    const rerankStart = performance.now();
    const accepted = replayCandidates(input.query, candidates, replayTuning, "hybrid");
    try { ranked = rerankCandidates(input.query, accepted, replayTuning.rerankWeights); }
    catch { degradation.push("重排序不可用，已回退融合顺序"); ranked = replayCandidates(input.query, candidates, replayTuning, "hybrid"); }
    stageMs.rerank = elapsed(rerankStart);
  } else {
    ranked = replayCandidates(input.query, candidates, replayTuning, "hybrid");
  }
  stageMs.fusion = elapsed(fusionStart);
  return {
    results: ranked.slice(0, limit),
    evidenceCandidates: ranked.slice(0, evidenceLimit),
    diagnostics: { mode, stageMs, degradation, vectorCount: vector.length, keywordCount: keyword.length, candidates, confidence: assessRetrievalConfidence(input.query, ranked.slice(0, limit), config) },
  };
}

export async function retrieveRelevantChunks(input: RetrievalQuery): Promise<RetrievalResult[]> {
  return (await retrieveWithDiagnostics(input)).results;
}
