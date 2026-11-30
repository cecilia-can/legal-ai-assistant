import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ queryRaw: vi.fn(), assertAccess: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: mocks.queryRaw } }));
vi.mock("./access", () => ({ assertKnowledgeBaseAccess: mocks.assertAccess }));
vi.mock("./config", () => ({ getEmbeddingConfig: () => ({ model: "text-embedding-v4", dimensions: 1536 }) }));

import { extractKeywordTerms, retrieveKeywordChunks } from "./keyword";

beforeEach(() => { vi.clearAllMocks(); mocks.queryRaw.mockResolvedValue([]); });

describe("授权关键词检索", () => {
  it("提取法条与中文短词并限制词项", () => {
    expect(extractKeywordTerms("示例条例第十二条的异议期")).toEqual(expect.arrayContaining(["第十二条", "异议", "异议期"]));
    expect(extractKeywordTerms("%_\\")).toEqual([]);
    expect(extractKeywordTerms("长".repeat(1000)).length).toBeLessThanOrEqual(24);
  });

  it("与向量通道使用同一授权、活动集、OCR 和模型过滤", async () => {
    await retrieveKeywordChunks({ userId: "owner", query: "第十二条异议期", knowledgeBaseId: "kb", category: "法规", limit: 200 });
    expect(mocks.assertAccess).toHaveBeenCalledWith("owner", "kb");
    const query = mocks.queryRaw.mock.calls[0][0];
    expect(query.sql).toContain('knowledge_base."ownerId" =');
    expect(query.sql).toContain('knowledge_base."id" =');
    expect(query.sql).toContain('document."category" =');
    expect(query.sql).toContain('chunk_set."status" = \'active\'');
    expect(query.sql).toContain('chunk_set."normalizedContentHash" = document."normalizedContentHash"');
    expect(query.sql).toContain('document."reviewedNormalizedHash" = document."normalizedContentHash"');
    expect(query.sql).toContain('embedding."contentHash" = chunk."contentHash"');
    expect(query.sql).toContain('embedding."model" =');
    expect(query.sql).toContain('embedding."dimensions" =');
    expect(query.values).toContain("owner");
    expect(query.values).toContain("kb");
    expect(query.values).toContain(40);
    expect(query.values).toContain("%异议%");
    expect(query.sql).toContain("word_similarity(CAST(");
    expect(query.sql).toContain("AS text)");
  });

  it("无有效词项时不查询数据库", async () => {
    expect(await retrieveKeywordChunks({ userId: "owner", query: "%_" })).toEqual([]);
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });
});
