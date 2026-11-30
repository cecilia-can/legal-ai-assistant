export type RetrievalDebugCandidate = {
  chunkId: string;
  documentId: string;
  knowledgeBaseId: string;
  documentTitle: string;
  category: string | null;
  sectionPath: string | null;
  pageFrom: number | null;
  pageTo: number | null;
  text: string;
  vectorRank: number | null;
  keywordRank: number | null;
  vectorSimilarity: number | null;
  keywordScore: number | null;
  fusionScore: number;
  rerankScore: number | null;
  finalRank: number | null;
  excludedReason: string | null;
};

export type RetrievalDebugResponse = {
  mode: "vector" | "hybrid" | "rerank";
  stageMs: Record<string, number>;
  degradation: string[];
  vectorCount: number;
  keywordCount: number;
  confidence: {
    decision: "accepted" | "insufficient-evidence";
    reason: string;
    candidateCount: number;
    article: string | null;
    strongestVectorSimilarity: number | null;
    strongestKeywordScore: number | null;
    strongestLexicalCoverage: number | null;
    strongestDistinctiveCoverage: number | null;
    strongestDistinctiveSpanCount: number | null;
    strongestTopicAnchorCoverage: number | null;
    hasChannelAgreement: boolean;
  };
  results: RetrievalDebugCandidate[];
  candidates: RetrievalDebugCandidate[];
};
