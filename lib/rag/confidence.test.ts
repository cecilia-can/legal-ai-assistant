import { describe, expect, it } from "vitest";
import { assessRetrievalConfidence, distinctiveEvidence, topicAnchorEvidence } from "./confidence";
import { fuseCandidates } from "./rank";
import type { RetrievalResult } from "./retrieval-db";

function result(chunkId: string, similarity: number, overrides: Partial<RetrievalResult> = {}): RetrievalResult {
  return { chunkId, documentId: "doc", knowledgeBaseId: "kb", sourceIdentifier: "source", ordinal: 1, documentTitle: "民法典", category: "法规", text: "第五百八十五条 违约金。", sectionPath: "第五百八十五条", locator: { article: "第五百八十五条" }, pageFrom: 1, pageTo: 1, similarity, ...overrides };
}
const config = { confidenceGateEnabled: true, minEvidenceVectorSimilarity: 0.6, minEvidenceKeywordSimilarity: 0.4, minEvidenceLexicalCoverage: 0, minEvidenceDistinctiveCoverage: 0, minEvidenceDistinctiveSpanCount: 0, minEvidenceTopicAnchorCoverage: 0, requireEvidenceChannelAgreement: false };

describe("检索置信度", () => {
  it("空候选始终拒答", () => {
    expect(assessRetrievalConfidence("违约金", [], config)).toMatchObject({ decision: "insufficient-evidence", reason: "no-candidates" });
  });

  it("精确法条可作为独立的强证据", () => {
    expect(assessRetrievalConfidence("第五百八十五条如何规定", fuseCandidates([result("a", 0.3)], []), config)).toMatchObject({ decision: "accepted", reason: "exact-article" });
  });

  it("弱通道候选在启用门槛时拒答，未启用则保持兼容", () => {
    const candidates = fuseCandidates([result("a", 0.45)], []);
    expect(assessRetrievalConfidence("违约责任", candidates, config)).toMatchObject({ decision: "insufficient-evidence", reason: "below-evidence-threshold" });
    expect(assessRetrievalConfidence("违约责任", candidates, { ...config, confidenceGateEnabled: false })).toMatchObject({ decision: "accepted", reason: "gate-disabled" });
  });

  it("可要求候选覆盖问题中的足够词项", () => {
    const generic = fuseCandidates([result("generic", 0.9, { text: "买卖合同应当履行付款义务。", sectionPath: "合同履行" })], []);
    expect(assessRetrievalConfidence("劳动合同试用期最长多久", generic, { ...config, minEvidenceLexicalCoverage: 0.2 })).toMatchObject({ decision: "insufficient-evidence", reason: "insufficient-lexical-coverage" });
  });

  it("泛法律问法不应伪造特征短语一致性", () => {
    const generic = fuseCandidates([result("generic", 0.9, { text: "买卖合同应当按照约定履行义务。", sectionPath: "合同履行" })], []);
    expect(assessRetrievalConfidence("劳动合同约定的试用期最长可以是多久", generic, { ...config, minEvidenceDistinctiveCoverage: 0.2, minEvidenceDistinctiveSpanCount: 1 })).toMatchObject({ decision: "insufficient-evidence", reason: "insufficient-distinctive-coverage" });
  });

  it("个人信息和同意等独立特征短语可组成充分证据", () => {
    const personalInfo = fuseCandidates([result("personal", 0.9, { text: "处理个人信息应当征得该自然人或者其监护人同意，个人信息的处理包括收集。", sectionPath: "第一千零三十五条" })], []);
    const evidence = distinctiveEvidence("企业收集个人信息时需要取得哪些同意", personalInfo[0]!);
    expect(evidence.spanCount).toBeGreaterThanOrEqual(2);
    expect(assessRetrievalConfidence("企业收集个人信息时需要取得哪些同意", personalInfo, { ...config, minEvidenceDistinctiveCoverage: 0.2, minEvidenceDistinctiveSpanCount: 2 })).toMatchObject({ decision: "accepted", reason: "strong-vector" });
  });

  it("专项法律主题不能由未提及该主题的一般法条替代", () => {
    const generalTransport = fuseCandidates([result("transport", 0.9, { text: "承运人迟延运输造成旅客损失的，应当承担赔偿责任。", sectionPath: "运输合同" })], []);
    expect(topicAnchorEvidence("海上货物运输中承运人迟延交货，应承担怎样的赔偿责任？", generalTransport[0]!)).toMatchObject({ coverage: 0, anchors: ["海上"] });
    expect(assessRetrievalConfidence("海上货物运输中承运人迟延交货，应承担怎样的赔偿责任？", generalTransport, { ...config, minEvidenceTopicAnchorCoverage: 1 })).toMatchObject({ decision: "insufficient-evidence", reason: "insufficient-topic-anchor-coverage" });
  });

  it("专题锚点在候选中直接出现时不会错误拒答", () => {
    const personalInfo = fuseCandidates([result("personal", 0.9, { text: "处理个人信息应当征得同意。", sectionPath: "第一千零三十五条" })], []);
    expect(assessRetrievalConfidence("企业收集个人信息时需要取得哪些同意", personalInfo, { ...config, minEvidenceTopicAnchorCoverage: 1 })).toMatchObject({ decision: "accepted", reason: "strong-vector" });
  });
});
