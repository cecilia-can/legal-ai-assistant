import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), retrieve: vi.fn() }));
vi.mock("@/lib/auth/require-api-session", () => ({ requireApiSession: mocks.session }));
vi.mock("@/lib/rag/retrieval", () => ({ retrieveWithDiagnostics: mocks.retrieve }));
vi.mock("@/lib/rag/access", () => ({ KnowledgeBaseAccessError: class KnowledgeBaseAccessError extends Error {} }));

import { KnowledgeBaseAccessError } from "@/lib/rag/access";
import { POST } from "./route";

function request(body: unknown) {
  return new Request("http://localhost/api/retrieval-debug", { method: "POST", headers: { "Content-Type": "application/json", origin: "http://localhost" }, body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ userId: "owner", error: null });
  mocks.retrieve.mockResolvedValue({ results: [], diagnostics: { mode: "rerank", stageMs: { vector: 12, keyword: 3 }, degradation: [], vectorCount: 0, keywordCount: 0, confidence: { decision: "insufficient-evidence", reason: "no-candidates", candidateCount: 0, article: null, strongestVectorSimilarity: null, strongestKeywordScore: null, strongestLexicalCoverage: null, strongestDistinctiveCoverage: null, strongestDistinctiveSpanCount: null, strongestTopicAnchorCoverage: null, hasChannelAgreement: false }, candidates: [] } });
});

describe("检索调试 API", () => {
  it("未登录返回 401 且不运行检索", async () => {
    mocks.session.mockResolvedValue({ userId: null, error: Response.json({ code: 401 }, { status: 401 }) });
    const response = await POST(request({ query: "第十二条" }));
    expect(response.status).toBe(401);
    expect(mocks.retrieve).not.toHaveBeenCalled();
  });

  it("严格拒绝伪造用户、向量、SQL 及超范围数量", async () => {
    for (const body of [
      { query: "第十二条", userId: "other" },
      { query: "第十二条", vector: [1, 2] },
      { query: "第十二条", sql: "SELECT *" },
      { query: "第十二条", limit: 21 },
    ]) expect((await POST(request(body))).status).toBe(400);
    expect(mocks.retrieve).not.toHaveBeenCalled();
  });

  it("只使用服务端会话身份，返回私有且不缓存的调试结果", async () => {
    const response = await POST(request({ query: "第十二条", knowledgeBaseId: "kb", limit: 3 }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.retrieve).toHaveBeenCalledWith({ userId: "owner", query: "第十二条", knowledgeBaseId: "kb", limit: 3 });
    expect(await response.json()).toMatchObject({ code: 0, data: { mode: "rerank", stageMs: { vector: 12, keyword: 3 } } });
  });

  it("跨用户显式知识库返回 404 且不泄露存在信息", async () => {
    mocks.retrieve.mockRejectedValue(new KnowledgeBaseAccessError());
    const response = await POST(request({ query: "第十二条", knowledgeBaseId: "private-other" }));
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("private-other");
  });
});
