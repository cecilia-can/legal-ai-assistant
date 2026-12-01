export type RetrievalRoute = "none" | "internal" | "official" | "both";

const INTERNAL_PATTERNS = [
  /(?:我的|本次|已上传|上传的|内部|公司|企业).{0,12}(?:知识库|资料|文件|文档|合同|制度|模板)/,
  /(?:知识库|上传文件|合同模板|公司制度).{0,8}(?:里|中|根据|查)/,
];
const OFFICIAL_PATTERNS = [
  /(?:法|条例|办法|规定|司法解释|行政法规).{0,12}(?:第.{0,5}条|全文|原文|最新|现行|效力|修订|废止|发布机关)/,
  /(?:劳动法|劳动合同法|民法典|刑法|公司法|消费者权益保护法|个人信息保护法)/,
];
const COMPARE_PATTERN = /(?:对照|比对|结合|同时|一起).{0,16}(?:知识库|文件|合同|法规|法律|官网|官方)/;

/** Routes source selection without exposing private material to external search. */
export function decideRetrievalRoute(query: string): RetrievalRoute {
  const text = query.replace(/\s+/g, " ").trim();
  if (!text) return "none";
  const internal = INTERNAL_PATTERNS.some((pattern) => pattern.test(text));
  const official = OFFICIAL_PATTERNS.some((pattern) => pattern.test(text));
  if (internal && (official || COMPARE_PATTERN.test(text))) return "both";
  if (internal) return "internal";
  if (official) return "official";
  return "none";
}
