import type { RetrievalResult } from "./retrieval-db";

export const RERANK_VERSION = "local-legal-v1";
export type RerankWeights = {
  fusion: number;
  lexical: number;
  article: number;
  structure: number;
  vector: number;
};
export const RERANK_WEIGHTS: RerankWeights = { fusion: 60, lexical: 0.8, article: 0.8, structure: 0.7, vector: 0.2 };

/**
 * Parameters used only when replaying an already retrieved candidate pool for
 * evaluation.  Production callers continue to use the configured defaults.
 */
export type OfflineRetrievalTuning = {
  candidatePool: number;
  minVectorOnlySimilarity: number;
  minKeywordSimilarity: number;
  rrfK: number;
  rerankWeights: RerankWeights;
};

export type RankedCandidate = RetrievalResult & {
  vectorRank: number | null;
  keywordRank: number | null;
  vectorSimilarity: number | null;
  keywordScore: number | null;
  fusionScore: number;
  rerankScore: number | null;
  excludedReason: string | null;
};

const stableOrder = (a: RankedCandidate, b: RankedCandidate) => a.sourceIdentifier.localeCompare(b.sourceIdentifier) || a.ordinal - b.ordinal || a.chunkId.localeCompare(b.chunkId);

export function fuseCandidates(vector: RetrievalResult[], keyword: RetrievalResult[], rrfK = 60): RankedCandidate[] {
  const byId = new Map<string, RankedCandidate>();
  for (const [channel, rows] of [["vector", vector], ["keyword", keyword]] as const) {
    rows.forEach((result, index) => {
      let candidate = byId.get(result.chunkId);
      if (!candidate) {
        candidate = { ...result, vectorRank: null, keywordRank: null, vectorSimilarity: null, keywordScore: null, fusionScore: 0, rerankScore: null, excludedReason: null };
        byId.set(result.chunkId, candidate);
      }
      candidate.fusionScore += 1 / (rrfK + index + 1);
      if (channel === "vector") { candidate.vectorRank = index + 1; candidate.vectorSimilarity = result.similarity; }
      else { candidate.keywordRank = index + 1; candidate.keywordScore = result.similarity; }
    });
  }
  return [...byId.values()].sort((a, b) => b.fusionScore - a.fusionScore || stableOrder(a, b));
}

function trigrams(text: string) {
  const normalized = text.normalize("NFKC").replace(/\s+/g, "");
  if (normalized.length < 3) return new Set([normalized]);
  return new Set(Array.from({ length: normalized.length - 2 }, (_, index) => normalized.slice(index, index + 3)));
}

function structuralBonus(query: string, sectionPath: string | null, weights: RerankWeights) {
  if (!sectionPath) return 0;
  const intents: [RegExp, RegExp][] = [
    [/法院|法官|裁判理由|如何分析/, /法院观点|裁判理由/],
    [/争议焦点|争议问题/, /争议焦点/],
    [/事实|经过/, /事实/],
    [/判决结果|裁判结果/, /判决结果|裁判结果/],
    [/违约|赔偿/, /违约责任|赔偿/],
  ];
  return intents.some(([question, section]) => question.test(query) && section.test(sectionPath)) ? weights.structure : 0;
}

function overlap(a: string, b: string) {
  const left = trigrams(a);
  const right = trigrams(b);
  const shared = [...left].filter((term) => right.has(term)).length;
  return shared / Math.max(1, Math.min(left.size, right.size));
}

export function suppressOverlappingCandidates(candidates: RankedCandidate[]) {
  const kept: RankedCandidate[] = [];
  for (const candidate of candidates) {
    const duplicate = kept.find((prior) => prior.documentId === candidate.documentId && overlap(prior.text, candidate.text) >= 0.88);
    if (duplicate) candidate.excludedReason = `与切片 ${duplicate.chunkId} 正文高度重复`;
    else kept.push(candidate);
  }
  return kept;
}

/**
 * Rebuilds a hybrid or reranked result from candidates captured in one
 * retrieval. This deliberately performs no database or embedding request, so
 * an evaluation sweep cannot multiply provider calls by its parameter count.
 */
export function replayCandidates(
  query: string,
  rawCandidates: RankedCandidate[],
  tuning: OfflineRetrievalTuning,
  mode: "hybrid" | "rerank" = "rerank",
) {
  const pool = Math.min(Math.max(Math.floor(tuning.candidatePool), 1), 40);
  const candidates = rawCandidates.map((raw) => {
    const vectorEligible = raw.vectorRank !== null && raw.vectorRank <= pool;
    const keywordEligible = raw.keywordRank !== null && raw.keywordRank <= pool && (raw.keywordScore ?? 0) >= tuning.minKeywordSimilarity;
    const fusionScore =
      (vectorEligible ? 1 / (tuning.rrfK + raw.vectorRank!) : 0) +
      (keywordEligible ? 1 / (tuning.rrfK + raw.keywordRank!) : 0);
    return {
      ...raw,
      fusionScore,
      rerankScore: null,
      excludedReason: null,
      vectorRank: vectorEligible ? raw.vectorRank : null,
      keywordRank: keywordEligible ? raw.keywordRank : null,
    };
  }).filter((candidate) => candidate.vectorRank !== null || candidate.keywordRank !== null)
    .sort((a, b) => b.fusionScore - a.fusionScore || stableOrder(a, b));
  const accepted = suppressOverlappingCandidates(candidates).filter((candidate) => {
    if (candidate.keywordRank !== null || candidate.vectorSimilarity === null || candidate.vectorSimilarity >= tuning.minVectorOnlySimilarity) return true;
    candidate.excludedReason = "向量单通道相似度不足";
    return false;
  });
  return mode === "rerank" ? rerankCandidates(query, accepted, tuning.rerankWeights) : accepted;
}

export function rerankCandidates(query: string, candidates: RankedCandidate[], weights: RerankWeights = RERANK_WEIGHTS): RankedCandidate[] {
  if (candidates.length > 80) throw new Error("重排序候选超过上限。");
  const article = query.normalize("NFKC").match(/第[一二三四五六七八九十百千万零〇0-9]{1,12}条/)?.[0];
  const queryTerms = trigrams(query);
  for (const candidate of candidates) {
    const contentTerms = trigrams(`${candidate.documentTitle}${candidate.sectionPath ?? ""}${candidate.text}`);
    const lexical = [...queryTerms].filter((term) => contentTerms.has(term)).length / Math.max(1, queryTerms.size);
    const articleMatch = article && `${candidate.sectionPath ?? ""}${candidate.text}`.includes(article) ? 1 : 0;
    candidate.rerankScore = candidate.fusionScore * weights.fusion + lexical * weights.lexical + articleMatch * weights.article + structuralBonus(query, candidate.sectionPath, weights) + (candidate.vectorSimilarity ?? 0) * weights.vector;
  }
  return [...candidates].sort((a, b) => (b.rerankScore ?? 0) - (a.rerankScore ?? 0) || stableOrder(a, b));
}
