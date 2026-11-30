import type { RetrievalConfig } from "./config";
import type { RankedCandidate } from "./rank";

export type RetrievalConfidence = {
  decision: "accepted" | "insufficient-evidence";
  reason: "gate-disabled" | "no-candidates" | "exact-article" | "strong-vector" | "strong-keyword" | "channel-agreement-required" | "insufficient-lexical-coverage" | "insufficient-distinctive-coverage" | "insufficient-topic-anchor-coverage" | "below-evidence-threshold";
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

const articlePattern = /第[一二三四五六七八九十百千万零〇0-9]{1,12}条/;

function maximum(values: Array<number | null>) {
  const finite = values.filter((value): value is number => value !== null && Number.isFinite(value));
  return finite.length ? Math.max(...finite) : null;
}

function articleMatch(article: string | null, candidate: RankedCandidate) {
  return Boolean(article && `${candidate.sectionPath ?? ""}${candidate.text}`.includes(article));
}

function trigrams(text: string) {
  const normalized = text.normalize("NFKC").replace(/\s+/g, "");
  if (!normalized) return new Set<string>();
  if (normalized.length < 3) return new Set([normalized]);
  return new Set(Array.from({ length: normalized.length - 2 }, (_, index) => normalized.slice(index, index + 3)));
}

const genericLegalPhrases = [
  "人民法院", "当事人", "合同", "义务", "责任", "约定", "应当", "可以", "是否", "如何", "哪些", "什么", "需要", "通常", "一般", "规则", "规定", "处理", "请求", "主张", "一方", "对方", "依据", "进行", "其中", "没有", "或者", "以及",
].sort((left, right) => right.length - left.length);

// These are legal-domain qualifiers, not retrieval keywords. If a question
// explicitly names one, a general civil-law passage that omits it is not
// sufficient evidence merely because both discuss procedure or liability.
const topicAnchorPatterns = [
  "刑事拘留", "取保候审", "犯罪嫌疑人", "行政处罚", "行政强制", "行政复议",
  "外国人工作", "签证", "海上", "海商", "船舶", "共同海损", "商标", "专利",
  "海关", "报关", "危险化学品", "劳动争议", "个人信息", "共有产权",
].sort((left, right) => right.length - left.length);

function distinctiveQuery(query: string) {
  let normalized = query.normalize("NFKC").replace(articlePattern, "").replace(/\s+/g, "");
  for (const phrase of genericLegalPhrases) normalized = normalized.replaceAll(phrase, "");
  return normalized.replace(/[^\p{Script=Han}a-zA-Z0-9]/gu, "");
}

export function distinctiveEvidence(query: string, candidate: RankedCandidate) {
  const distinctive = distinctiveQuery(query);
  if (distinctive.length < 2) return { coverage: 0, spanCount: 0 };
  const source = `${candidate.documentTitle}${candidate.sectionPath ?? ""}${candidate.text}`.normalize("NFKC").replace(/\s+/g, "");
  let covered = 0;
  let spanCount = 0;
  for (let index = 0; index < distinctive.length;) {
    let matchLength = 0;
    for (let end = distinctive.length; end >= index + 2; end--) {
      if (source.includes(distinctive.slice(index, end))) {
        matchLength = end - index;
        break;
      }
    }
    if (matchLength) {
      covered += matchLength;
      spanCount += 1;
      index += matchLength;
    } else index += 1;
  }
  return { coverage: covered / distinctive.length, spanCount };
}

export function topicAnchorEvidence(query: string, candidate: RankedCandidate) {
  const normalized = query.normalize("NFKC").replace(/\s+/g, "");
  const anchors = topicAnchorPatterns.filter((anchor) => normalized.includes(anchor));
  if (!anchors.length) return { coverage: 1, anchors };
  const source = `${candidate.documentTitle}${candidate.sectionPath ?? ""}${candidate.text}`.normalize("NFKC").replace(/\s+/g, "");
  const matched = anchors.filter((anchor) => source.includes(anchor));
  return { coverage: matched.length / anchors.length, anchors };
}

export function lexicalCoverage(query: string, candidate: RankedCandidate) {
  const queryTerms = trigrams(query);
  if (!queryTerms.size) return 0;
  const sourceTerms = trigrams(`${candidate.documentTitle}${candidate.sectionPath ?? ""}${candidate.text}`);
  return [...queryTerms].filter((term) => sourceTerms.has(term)).length / queryTerms.size;
}

/**
 * Turns ranked evidence into an auditable decision. It has no I/O and never
 * changes candidate ordering, so it is safe for the chat path and evaluation.
 */
export function assessRetrievalConfidence(query: string, candidates: RankedCandidate[], config: Pick<RetrievalConfig, "confidenceGateEnabled" | "minEvidenceVectorSimilarity" | "minEvidenceKeywordSimilarity" | "minEvidenceLexicalCoverage" | "minEvidenceDistinctiveCoverage" | "minEvidenceDistinctiveSpanCount" | "minEvidenceTopicAnchorCoverage" | "requireEvidenceChannelAgreement">): RetrievalConfidence {
  const article = query.normalize("NFKC").match(articlePattern)?.[0] ?? null;
  const strongestVectorSimilarity = maximum(candidates.map((candidate) => candidate.vectorRank === null ? null : candidate.vectorSimilarity));
  const strongestKeywordScore = maximum(candidates.map((candidate) => candidate.keywordRank === null ? null : candidate.keywordScore));
  const strongestLexicalCoverage = maximum(candidates.map((candidate) => lexicalCoverage(query, candidate)));
  const distinctive = candidates.map((candidate) => distinctiveEvidence(query, candidate));
  const strongestDistinctiveCoverage = maximum(distinctive.map((value) => value.coverage));
  const strongestDistinctiveSpanCount = maximum(distinctive.map((value) => value.spanCount));
  const strongestTopicAnchorCoverage = maximum(candidates.map((candidate) => topicAnchorEvidence(query, candidate).coverage));
  const hasChannelAgreement = candidates.some((candidate) => candidate.vectorRank !== null && candidate.keywordRank !== null);
  const base = { candidateCount: candidates.length, article, strongestVectorSimilarity, strongestKeywordScore, strongestLexicalCoverage, strongestDistinctiveCoverage, strongestDistinctiveSpanCount, strongestTopicAnchorCoverage, hasChannelAgreement };
  if (!candidates.length) return { decision: "insufficient-evidence", reason: "no-candidates", ...base };
  if (!config.confidenceGateEnabled) return { decision: "accepted", reason: "gate-disabled", ...base };
  if (candidates.some((candidate) => articleMatch(article, candidate))) return { decision: "accepted", reason: "exact-article", ...base };
  const lexicalCandidates = candidates.filter((candidate) => lexicalCoverage(query, candidate) >= config.minEvidenceLexicalCoverage);
  const evidenceCandidates = lexicalCandidates.filter((candidate) => {
    const signal = distinctiveEvidence(query, candidate);
    return signal.coverage >= config.minEvidenceDistinctiveCoverage && signal.spanCount >= config.minEvidenceDistinctiveSpanCount;
  });
  const topicCandidates = evidenceCandidates.filter((candidate) => topicAnchorEvidence(query, candidate).coverage >= config.minEvidenceTopicAnchorCoverage);
  const vectorCandidate = topicCandidates.some((candidate) => candidate.vectorRank !== null && (candidate.vectorSimilarity ?? 0) >= config.minEvidenceVectorSimilarity);
  const keywordCandidate = topicCandidates.some((candidate) => candidate.keywordRank !== null && (candidate.keywordScore ?? 0) >= config.minEvidenceKeywordSimilarity);
  if (config.requireEvidenceChannelAgreement && !hasChannelAgreement) return { decision: "insufficient-evidence", reason: "channel-agreement-required", ...base };
  if (vectorCandidate) return { decision: "accepted", reason: "strong-vector", ...base };
  if (keywordCandidate) return { decision: "accepted", reason: "strong-keyword", ...base };
  if (candidates.some((candidate) => candidate.vectorRank !== null || candidate.keywordRank !== null) && !lexicalCandidates.length) return { decision: "insufficient-evidence", reason: "insufficient-lexical-coverage", ...base };
  if (lexicalCandidates.length && !evidenceCandidates.length) return { decision: "insufficient-evidence", reason: "insufficient-distinctive-coverage", ...base };
  if (evidenceCandidates.length && !topicCandidates.length) return { decision: "insufficient-evidence", reason: "insufficient-topic-anchor-coverage", ...base };
  return { decision: "insufficient-evidence", reason: "below-evidence-threshold", ...base };
}
