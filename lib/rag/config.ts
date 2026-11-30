const DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small";
const DEFAULT_EMBEDDING_DIMENSIONS = 1_536;
const DEFAULT_EMBEDDING_BASE_URL = "https://api.openai.com/v1";

function positiveInt(value: string | undefined, fallback: number, maximum: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= maximum ? parsed : fallback;
}

function nonNegativeInt(value: string | undefined, fallback: number, maximum: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= maximum ? parsed : fallback;
}

function unitInterval(value: string | undefined, fallback: number) {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : fallback;
}

function boolean(value: string | undefined, fallback: boolean) {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return fallback;
}

export type EmbeddingConfig = {
  apiKey: string;
  baseURL: string;
  model: string;
  dimensions: number;
  batchSize: number;
  maxRetries: number;
};

export type RetrievalConfig = {
  mode: "vector" | "hybrid" | "rerank";
  topK: number;
  candidatePool: number;
  rrfK: number;
  minVectorOnlySimilarity: number;
  minKeywordSimilarity: number;
  minSimilarity: number;
  confidenceGateEnabled: boolean;
  minEvidenceVectorSimilarity: number;
  minEvidenceKeywordSimilarity: number;
  minEvidenceLexicalCoverage: number;
  minEvidenceDistinctiveCoverage: number;
  minEvidenceDistinctiveSpanCount: number;
  minEvidenceTopicAnchorCoverage: number;
  requireEvidenceChannelAgreement: boolean;
  evidenceVerifierEnabled: boolean;
  evidenceVerifierMaxCandidates: number;
  evidenceVerifierMaxCandidateCharacters: number;
  maxChunkCharacters: number;
  maxContextCharacters: number;
};

export function isRagEnabled() {
  return process.env.RAG_ENABLED?.trim().toLowerCase() === "true";
}

export function getEmbeddingConfig(): EmbeddingConfig {
  const apiKey = process.env.EMBEDDING_API_KEY?.trim();
  if (!apiKey) throw new Error("未配置 EMBEDDING_API_KEY，无法执行向量化或检索。");
  return {
    apiKey,
    baseURL: process.env.EMBEDDING_BASE_URL?.trim() || DEFAULT_EMBEDDING_BASE_URL,
    model: process.env.EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL,
    dimensions: positiveInt(process.env.EMBEDDING_DIMENSIONS, DEFAULT_EMBEDDING_DIMENSIONS, 3_072),
    batchSize: positiveInt(process.env.EMBEDDING_BATCH_SIZE, 16, 64),
    maxRetries: positiveInt(process.env.EMBEDDING_MAX_RETRIES, 2, 5),
  };
}

export function getRetrievalConfig(): RetrievalConfig {
  const mode = process.env.RAG_RETRIEVAL_MODE?.trim().toLowerCase();
  return {
    mode: mode === "hybrid" || mode === "rerank" ? mode : "vector" as "vector" | "hybrid" | "rerank",
    topK: positiveInt(process.env.RAG_TOP_K, 5, 20),
    candidatePool: positiveInt(process.env.RAG_CANDIDATE_POOL, 20, 40),
    rrfK: positiveInt(process.env.RAG_RRF_K, 60, 200),
    minVectorOnlySimilarity: unitInterval(process.env.RAG_MIN_VECTOR_ONLY_SIMILARITY, 0.55),
    minKeywordSimilarity: unitInterval(process.env.RAG_MIN_KEYWORD_SIMILARITY, 0),
    minSimilarity: unitInterval(process.env.RAG_MIN_SIMILARITY, 0.35),
    confidenceGateEnabled: boolean(process.env.RAG_CONFIDENCE_GATE_ENABLED, false),
    minEvidenceVectorSimilarity: unitInterval(process.env.RAG_MIN_EVIDENCE_VECTOR_SIMILARITY, 0.6),
    minEvidenceKeywordSimilarity: unitInterval(process.env.RAG_MIN_EVIDENCE_KEYWORD_SIMILARITY, 0.4),
    minEvidenceLexicalCoverage: unitInterval(process.env.RAG_MIN_EVIDENCE_LEXICAL_COVERAGE, 0),
    minEvidenceDistinctiveCoverage: unitInterval(process.env.RAG_MIN_EVIDENCE_DISTINCTIVE_COVERAGE, 0),
    minEvidenceDistinctiveSpanCount: nonNegativeInt(process.env.RAG_MIN_EVIDENCE_DISTINCTIVE_SPAN_COUNT, 0, 10),
    minEvidenceTopicAnchorCoverage: unitInterval(process.env.RAG_MIN_EVIDENCE_TOPIC_ANCHOR_COVERAGE, 0),
    requireEvidenceChannelAgreement: boolean(process.env.RAG_REQUIRE_EVIDENCE_CHANNEL_AGREEMENT, false),
    evidenceVerifierEnabled: boolean(process.env.RAG_EVIDENCE_VERIFIER_ENABLED, false),
    evidenceVerifierMaxCandidates: positiveInt(process.env.RAG_EVIDENCE_VERIFIER_MAX_CANDIDATES, 3, 5),
    evidenceVerifierMaxCandidateCharacters: positiveInt(process.env.RAG_EVIDENCE_VERIFIER_MAX_CANDIDATE_CHARACTERS, 1_600, 4_000),
    maxChunkCharacters: positiveInt(process.env.RAG_MAX_CHUNK_CHARACTERS, 2_400, 12_000),
    maxContextCharacters: positiveInt(process.env.RAG_MAX_CONTEXT_CHARACTERS, 9_000, 40_000),
  };
}
