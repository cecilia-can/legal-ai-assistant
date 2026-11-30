import { describe, expect, it } from "vitest";
import { fuseCandidates, replayCandidates, rerankCandidates, RERANK_WEIGHTS, suppressOverlappingCandidates } from "./rank";
import type { RetrievalResult } from "./retrieval-db";

function hit(chunkId: string, overrides: Partial<RetrievalResult> = {}): RetrievalResult {
  return { chunkId, documentId: "doc", knowledgeBaseId: "kb", sourceIdentifier: "source", ordinal: 1, documentTitle: "示例条例", category: "法规", text: "第十二条 通知期限为十日。", sectionPath: "第十二条", locator: { article: "第十二条" }, pageFrom: null, pageTo: null, similarity: 0.8, ...overrides };
}

describe("混合检索排序", () => {
  it("双通道同切片合并并保留来源排名", () => {
    const candidates = fuseCandidates([hit("a"), hit("b", { ordinal: 2 })], [hit("b", { ordinal: 2 }), hit("a")]);
    expect(candidates).toHaveLength(2);
    expect(candidates.find((item) => item.chunkId === "a")).toMatchObject({ vectorRank: 1, keywordRank: 2 });
    expect(candidates.find((item) => item.chunkId === "b")).toMatchObject({ vectorRank: 2, keywordRank: 1 });
  });

  it("抑制同文档高度重复正文，保留原因", () => {
    const candidates = fuseCandidates([hit("a"), hit("b", { ordinal: 2, text: "第十二条 通知期限为十日。" })], []);
    expect(suppressOverlappingCandidates(candidates)).toHaveLength(1);
    expect(candidates[1].excludedReason).toContain("高度重复");
  });

  it("法条精确命中优先且同分排序稳定", () => {
    const candidates = fuseCandidates([hit("unrelated", { sectionPath: "第九条", text: "其他条款内容。", similarity: 0.8 }), hit("article", { sectionPath: "第十二条", text: "通知期限十日。", ordinal: 2, similarity: 0.8 })], []);
    expect(rerankCandidates("第十二条通知期限", candidates)[0].chunkId).toBe("article");
  });

  it("案件问题优先展示对应的法院观点结构", () => {
    const candidates = fuseCandidates([hit("facts", { sectionPath: "事实", text: "交付清单未签字。" }), hit("view", { sectionPath: "法院观点", text: "交付事实应由主张者举证。", ordinal: 2 })], []);
    expect(rerankCandidates("交付清单缺失时法院如何分析举证责任", candidates)[0].chunkId).toBe("view");
  });

  it("本地重放可改变关键词阈值且不会改写原候选", () => {
    const raw = fuseCandidates([hit("vector-only", { similarity: 0.56 })], [hit("keyword", { ordinal: 2, similarity: 0.2 })]);
    const replayed = replayCandidates("通知期限", raw, { candidatePool: 20, minVectorOnlySimilarity: 0.55, minKeywordSimilarity: 0.3, rrfK: 60, rerankWeights: RERANK_WEIGHTS }, "hybrid");
    expect(replayed.map((item) => item.chunkId)).toEqual(["vector-only"]);
    expect(raw.find((item) => item.chunkId === "keyword")?.keywordRank).toBe(1);
  });
});
