import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RetrievalResult } from "./retrieval-db";

const mocks = vi.hoisted(() => ({ vector: vi.fn(), keyword: vi.fn(), assertAccess: vi.fn(), rerankFail: false }));
vi.mock("./retrieval-db", () => ({ retrieveRelevantChunks: mocks.vector }));
vi.mock("./keyword", () => ({ retrieveKeywordChunks: mocks.keyword }));
vi.mock("./access", () => ({ assertKnowledgeBaseAccess: mocks.assertAccess }));
vi.mock("./config", () => ({ getRetrievalConfig: () => ({ mode: "hybrid", topK: 5, candidatePool: 20, minVectorOnlySimilarity: 0.55 }) }));
vi.mock("./rank", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./rank")>();
  return { ...actual, rerankCandidates: (query: string, candidates: Parameters<typeof actual.rerankCandidates>[1]) => {
    if (mocks.rerankFail) throw new Error("rerank unavailable");
    return actual.rerankCandidates(query, candidates);
  } };
});

import { retrieveWithDiagnostics } from "./hybrid";

const result: RetrievalResult = { chunkId: "a", documentId: "doc", knowledgeBaseId: "kb", sourceIdentifier: "source", ordinal: 1, documentTitle: "文档", category: null, text: "通知期限十日", sectionPath: "第十二条", locator: {}, pageFrom: null, pageTo: null, similarity: 0.8 };

beforeEach(() => { vi.clearAllMocks(); mocks.rerankFail = false; mocks.vector.mockResolvedValue([result]); mocks.keyword.mockResolvedValue([result]); });

describe("混合检索降级", () => {
  it("同切片只返回一次", async () => {
    const response = await retrieveWithDiagnostics({ userId: "owner", query: "通知期限" });
    expect(response.results).toHaveLength(1);
    expect(response.diagnostics.candidates[0]).toMatchObject({ vectorRank: 1, keywordRank: 1 });
  });

  it("一个通道失败时保留另一个通道的授权结果", async () => {
    mocks.vector.mockRejectedValue(new Error("provider unavailable"));
    const response = await retrieveWithDiagnostics({ userId: "owner", query: "通知期限" });
    expect(response.results).toHaveLength(1);
    expect(response.diagnostics.degradation).toContain("向量检索不可用");
  });

  it("双通道失败时不伪造来源", async () => {
    mocks.vector.mockRejectedValue(new Error("provider unavailable"));
    mocks.keyword.mockRejectedValue(new Error("database unavailable"));
    await expect(retrieveWithDiagnostics({ userId: "owner", query: "通知期限" })).rejects.toThrow("均不可用");
  });

  it("显式越权知识库在查询前拒绝", async () => {
    mocks.assertAccess.mockRejectedValue(new Error("unauthorized"));
    await expect(retrieveWithDiagnostics({ userId: "other", query: "通知期限", knowledgeBaseId: "kb" })).rejects.toThrow("unauthorized");
    expect(mocks.vector).not.toHaveBeenCalled();
    expect(mocks.keyword).not.toHaveBeenCalled();
  });

  it("重排序失败时回退融合顺序并保留来源", async () => {
    mocks.rerankFail = true;
    const response = await retrieveWithDiagnostics({ userId: "owner", query: "通知期限" }, "rerank");
    expect(response.results.map((item) => item.chunkId)).toEqual(["a"]);
    expect(response.diagnostics.degradation).toContain("重排序不可用，已回退融合顺序");
  });
});
