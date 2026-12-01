import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  history: vi.fn(), memory: vi.fn(), recall: vi.fn(), enqueue: vi.fn(), process: vi.fn(),
  stream: vi.fn(), finish: vi.fn(), complete: vi.fn(), createRun: vi.fn(),
  memoryEnabled: vi.fn(), recallEnabled: vi.fn(),
  ragEnabled: vi.fn(), retrieve: vi.fn(), ragContext: vi.fn(),
  retrievalConfig: vi.fn(), verifyEvidence: vi.fn(),
  classifyIntent: vi.fn(),
  officialConfig: vi.fn(), officialSearch: vi.fn(), officialStream: vi.fn(),
}));

vi.mock("@/lib/api/api-response", () => ({ jsonError: (message: string, status: number) => Response.json({ message }, { status }) }));
vi.mock("@/lib/auth/require-api-session", () => ({ requireApiSession: async () => ({ userId: "u1" }) }));
vi.mock("@/lib/ai/rateLimit", () => ({ checkChatRateLimit: () => ({ allowed: true }), recordChatTokenUsage: () => ({ allowed: true }) }));
vi.mock("@/lib/ai/jailbreak", () => ({ isLatestUserJailbreak: () => false, getJailbreakRejectionMessage: () => "" }));
vi.mock("@/lib/rag/config", () => ({ isRagEnabled: mocks.ragEnabled, getRetrievalConfig: mocks.retrievalConfig }));
vi.mock("@/lib/rag/context", () => ({ buildRagContext: mocks.ragContext }));
vi.mock("@/lib/rag/retrieval", () => ({ retrieveWithDiagnostics: mocks.retrieve }));
vi.mock("@/lib/rag/evidence-verifier", () => ({ verifyEvidenceSupport: mocks.verifyEvidence }));
vi.mock("@/lib/official-law/config", () => ({ getOfficialLawSearchConfig: mocks.officialConfig }));
vi.mock("@/lib/official-law/search", () => ({ searchOfficialLaw: mocks.officialSearch }));
vi.mock("@/lib/ai/chatUsageLog", () => ({ logChatCompletion: vi.fn(), logJailbreakBlocked: vi.fn() }));
vi.mock("@/lib/memory/config", () => ({
  isConversationMemoryEnabled: mocks.memoryEnabled,
  isConversationMemoryRecallEnabled: mocks.recallEnabled,
  getConversationMemoryConfig: () => ({ compactionThreshold: 0.65, recentMessages: 2 }),
}));
vi.mock("@/lib/memory/recall", () => ({ retrieveConversationRecall: mocks.recall, buildConversationRecallContext: () => null }));
vi.mock("@/lib/memory/service", () => ({
  getConversationMemory: mocks.memory,
  enqueueMemoryCompaction: mocks.enqueue,
  processMemoryCompactionTask: mocks.process,
}));
vi.mock("@/lib/services/chatRunService", () => ({
  ChatRunServiceError: class extends Error {},
  createOrGetChatRun: mocks.createRun,
  finishChatRun: mocks.finish,
  completeChatRun: mocks.complete,
}));
vi.mock("@/lib/services/messageService", () => ({ MessageServiceError: class extends Error {}, listConversationMessagesForChat: mocks.history }));
vi.mock("@/lib/ai/client", () => ({
  AiConfigError: class extends Error {}, AiServiceError: class extends Error {},
  createChatCompletionStream: mocks.stream,
  createChatCompletionStreamWithOfficialSources: mocks.officialStream,
  extractDeltaText: (chunk: { choices: { delta: { content: string } }[] }) => chunk.choices[0]?.delta.content ?? "",
  extractUsageFromChunk: () => ({ prompt_tokens: 100, completion_tokens: 4 }),
}));
vi.mock("@/lib/ai/intent", () => ({
  classifyChatIntent: mocks.classifyIntent,
  clarificationMessage: (intent: { question: string }) => intent.question,
  routeFromIntent: (intent: { sources: string[] }) => intent.sources.includes("knowledge_base") && intent.sources.includes("official_law") ? "both" : intent.sources.includes("knowledge_base") ? "internal" : intent.sources.includes("official_law") ? "official" : "none",
}));
vi.mock("@/lib/ai/tokenizer", () => ({
  countMessagesTokens: (messages: { content: string }[]) => messages.reduce((total, message) => total + message.content.length, 0),
  getMaxInputTokens: () => 1_200,
}));

import { POST } from "@/app/api/chat/route";

const date = new Date("2026-01-01T00:00:00.000Z");
const oldMemory = {
  content: { summary: "用户更正月薪为 9600 元，原 8600 元有误", topics: ["劳动合同"], conclusions: [], openQuestions: [] },
  sourceMessageIds: ["m1"], coveredUntilMessageId: "m1", revision: 2,
};

function records(contents: string[]) {
  return contents.map((content, index) => ({ id: `m${index + 1}`, conversationId: "c1", role: index % 2 ? "assistant" : "user", content, createdAt: date }));
}

async function chat() {
  const response = await POST(new Request("http://localhost/api/chat", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ conversationId: "c1", content: "请继续", clientRequestId: crypto.randomUUID() }),
  }));
  return { response, body: await response.text() };
}

async function chatThenAbort() {
  const controller = new AbortController();
  const response = await POST(new Request("http://localhost/api/chat", {
    method: "POST", headers: { "content-type": "application/json" }, signal: controller.signal,
    body: JSON.stringify({ conversationId: "c1", content: "请继续", clientRequestId: crypto.randomUUID() }),
  }));
  controller.abort();
  return { response, body: await response.text() };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.memoryEnabled.mockReturnValue(true);
  mocks.ragEnabled.mockReturnValue(false);
  mocks.retrievalConfig.mockReturnValue({ evidenceVerifierEnabled: false });
  mocks.verifyEvidence.mockResolvedValue({ decision: "supported" });
  mocks.classifyIntent.mockResolvedValue({ kind: "unavailable", reason: "model-unavailable" });
  mocks.officialConfig.mockReturnValue({ enabled: false });
  mocks.officialSearch.mockResolvedValue({ sources: [], reason: "empty", durationMs: 1 });
  mocks.recallEnabled.mockReturnValue(false);
  mocks.memory.mockResolvedValue(null);
  mocks.enqueue.mockResolvedValue({ queued: false });
  mocks.process.mockResolvedValue("completed");
  mocks.createRun.mockResolvedValue({ kind: "created", run: { id: "run1" } });
  mocks.history.mockResolvedValue(records(["劳动合同法适用吗？"]));
  mocks.retrieve.mockResolvedValue({ results: [], diagnostics: { confidence: { decision: "accepted" } } });
  mocks.stream.mockImplementation(async () => ({
    async *[Symbol.asyncIterator]() {
      yield { choices: [{ delta: { content: "收到" }, finish_reason: "stop" }] };
    },
  }));
  mocks.officialStream.mockImplementation(async () => ({
    async *[Symbol.asyncIterator]() {
      yield { choices: [{ delta: { content: "官方资料回答" }, finish_reason: "stop" }] };
    },
  }));
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/chat memory integration", () => {
  it("未命中官方路由时不执行官方查询，保持普通模型流", async () => {
    mocks.history.mockResolvedValue(records(["帮我润色这段话"]));
    const { body } = await chat();
    expect(body).toContain("收到");
    expect(mocks.officialSearch).not.toHaveBeenCalled();
    expect(mocks.officialStream).not.toHaveBeenCalled();
    expect(mocks.stream).toHaveBeenCalledTimes(1);
  });

  it("官方资料存在时仅查询一次，发送来源快照并以受控资料生成", async () => {
    const officialSource = {
      kind: "official" as const, number: 1, sourceId: "npc-flk:law-1",
      documentTitle: "中华人民共和国劳动合同法", issuingAuthority: "全国人大常委会",
      url: "/api/official-law/download?bbbs=law-1", excerpt: "第十九条 劳动合同期限三个月以上不满一年的，试用期不得超过一个月。",
      publishedAt: "2012-12-28", effectiveAt: "2013-07-01", effectiveness: "有效",
    };
    mocks.history.mockResolvedValue(records(["劳动合同法关于试用期的最新规定是什么？"]));
    mocks.officialConfig.mockReturnValue({ enabled: true });
    mocks.officialSearch.mockResolvedValue({ sources: [officialSource], reason: null, durationMs: 12 });
    const { body } = await chat();
    expect(mocks.officialSearch).toHaveBeenCalledTimes(1);
    expect(mocks.officialSearch).toHaveBeenCalledWith("劳动合同法关于试用期的最新规定是什么？");
    expect(mocks.officialStream).toHaveBeenCalledWith(expect.any(Array), [officialSource], expect.any(Object));
    expect(body).toContain('"type":"sources"');
    expect(body).toContain('"kind":"official"');
    expect(body).toContain("官方资料回答");
    expect(mocks.complete).toHaveBeenCalledWith({ runId: "run1", content: "官方资料回答", sources: [officialSource] });
  });

  it("官方工具无可用资料时不发送来源快照，安全回退为普通回答", async () => {
    mocks.history.mockResolvedValue(records(["劳动合同法关于试用期的最新规定是什么？"]));
    mocks.officialConfig.mockReturnValue({ enabled: true });
    mocks.officialSearch.mockResolvedValue({ sources: [], reason: "timeout", durationMs: 8_000 });
    const { body } = await chat();
    expect(mocks.officialSearch).toHaveBeenCalledTimes(1);
    expect(mocks.officialStream).not.toHaveBeenCalled();
    expect(mocks.stream).toHaveBeenCalledTimes(1);
    expect(body).not.toContain('"type":"sources"');
    expect(mocks.complete).toHaveBeenCalledWith({ runId: "run1", content: "收到", sources: [] });
  });

  it("在文档对照目标不明确时保存并返回澄清问题，不检索或调用回答模型", async () => {
    mocks.classifyIntent.mockResolvedValue({
      kind: "classified",
      intent: {
        task: "document_comparison", sources: ["knowledge_base", "official_law"],
        needsClarification: true, missing: ["target_document"], question: "请提供需要对照的知识库文档名称。",
      },
    });
    const { response, body } = await chat();
    expect(response.status).toBe(200);
    expect(body).toContain("请提供需要对照的知识库文档名称");
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.stream).not.toHaveBeenCalled();
    expect(mocks.complete).toHaveBeenCalledWith(expect.objectContaining({
      runId: "run1", content: expect.stringContaining("需要先确认"),
    }));
  });

  it("将本次检索来源快照与完成的回答一起保存", async () => {
    const source = { number: 1, chunkId: "chunk-1", knowledgeBaseId: "kb-1", documentId: "doc-1", documentTitle: "劳动合同法", sectionPath: "第九条", pageFrom: 1, pageTo: 1, text: "第九条 不得扣押证件。" };
    mocks.ragEnabled.mockReturnValue(true);
    mocks.history.mockResolvedValue(records(["请根据我的知识库资料分析劳动合同法。"]));
    mocks.retrieve.mockResolvedValue({ results: [{ chunkId: "chunk-1" }], diagnostics: { confidence: { decision: "accepted" } } });
    mocks.ragContext.mockReturnValue({ content: "[来源1] 劳动合同法\n第九条 不得扣押证件。", sourceCount: 1, sources: [source] });
    await chat();
    expect(mocks.complete).toHaveBeenCalledWith({ runId: "run1", content: "收到", sources: [source] });
  });

  it("证据不足时不调用模型且不保存来源", async () => {
    mocks.ragEnabled.mockReturnValue(true);
    mocks.history.mockResolvedValue(records(["请根据我的知识库资料分析劳动合同法。"]));
    mocks.retrieve.mockResolvedValue({ results: [{ chunkId: "weak" }], diagnostics: { confidence: { decision: "insufficient-evidence", reason: "below-evidence-threshold" } } });
    const { response, body } = await chat();
    expect(response.status).toBe(200);
    expect(body).toContain("没有足以支持回答的可靠资料");
    expect(mocks.stream).not.toHaveBeenCalled();
    expect(mocks.complete).toHaveBeenCalledWith(expect.objectContaining({ runId: "run1", content: expect.stringContaining("可靠资料") }));
    expect(mocks.ragContext).not.toHaveBeenCalled();
  });

  it("启用通用核验后，核验不足时不调用回答模型", async () => {
    mocks.ragEnabled.mockReturnValue(true);
    mocks.history.mockResolvedValue(records(["请根据我的知识库资料分析劳动合同法。"]));
    mocks.retrievalConfig.mockReturnValue({ evidenceVerifierEnabled: true, evidenceVerifierMaxCandidates: 3, evidenceVerifierMaxCandidateCharacters: 1600 });
    mocks.retrieve.mockResolvedValue({ results: [{ chunkId: "generic", documentTitle: "民法典", sectionPath: "一般规定", text: "申请材料" }], diagnostics: { confidence: { decision: "accepted" } } });
    mocks.verifyEvidence.mockResolvedValue({ decision: "insufficient-evidence", reason: "missing-specialised-rule" });
    const { response, body } = await chat();
    expect(response.status).toBe(200);
    expect(body).toContain("没有足以支持回答的可靠资料");
    expect(mocks.verifyEvidence).toHaveBeenCalled();
    expect(mocks.stream).not.toHaveBeenCalled();
    expect(mocks.ragContext).not.toHaveBeenCalled();
  });

  it("启用通用核验且核验支持时继续正常生成", async () => {
    const source = { number: 1, chunkId: "chunk-1", knowledgeBaseId: "kb-1", documentId: "doc-1", documentTitle: "劳动合同法", sectionPath: "第九条", pageFrom: 1, pageTo: 1, text: "第九条 不得扣押证件。" };
    mocks.ragEnabled.mockReturnValue(true);
    mocks.history.mockResolvedValue(records(["请根据我的知识库资料分析劳动合同法。"]));
    mocks.retrievalConfig.mockReturnValue({ evidenceVerifierEnabled: true, evidenceVerifierMaxCandidates: 3, evidenceVerifierMaxCandidateCharacters: 1600 });
    mocks.retrieve.mockResolvedValue({ results: [{ chunkId: "chunk-1", documentTitle: "劳动合同法", sectionPath: "第九条", text: "第九条 不得扣押证件。" }], diagnostics: { confidence: { decision: "accepted" } } });
    mocks.ragContext.mockReturnValue({ content: "[来源1] 劳动合同法", sourceCount: 1, sources: [source] });
    await chat();
    expect(mocks.verifyEvidence).toHaveBeenCalled();
    expect(mocks.stream).toHaveBeenCalled();
    expect(mocks.complete).toHaveBeenCalledWith({ runId: "run1", content: "收到", sources: [source] });
  });

  it("answers a short conversation before any memory exists", async () => {
    const { response, body } = await chat();
    expect(response.status).toBe(200);
    expect(body).toContain("收到");
    expect(body).toContain('"type":"done"');
    expect(mocks.stream.mock.calls[0][0].at(-1)).toMatchObject({ content: "劳动合同法适用吗？" });
  });

  it("上游流异常时持久化失败终态并发送结构化错误事件", async () => {
    mocks.stream.mockImplementation(async () => ({
      async *[Symbol.asyncIterator]() {
        yield { choices: [{ delta: { content: "部分内容" }, finish_reason: null }] };
        throw new Error("upstream disconnected");
      },
    }));

    const { body } = await chat();
    expect(body).toContain("部分内容");
    expect(body).toContain('"type":"error"');
    expect(body).not.toContain('"type":"done"');
    expect(mocks.finish).toHaveBeenCalledWith(expect.objectContaining({
      runId: "run1", status: "failed", content: "部分内容", failureReason: "UPSTREAM_ERROR",
    }));
  });

  it("客户端取消时持久化取消终态并发送 cancelled 事件", async () => {
    const { body } = await chatThenAbort();
    expect(body).toContain('"type":"cancelled"');
    expect(body).not.toContain('"type":"done"');
    expect(mocks.finish).toHaveBeenCalledWith(expect.objectContaining({
      runId: "run1", status: "cancelled",
    }));
  });

  it("上游超时时持久化超时原因并发送结构化错误事件", async () => {
    mocks.stream.mockImplementation(async () => ({
      async *[Symbol.asyncIterator]() {
        const error = new Error("timeout");
        error.name = "APIConnectionTimeoutError";
        throw error;
      },
    }));

    const { body } = await chat();
    expect(body).toContain('"code":"UPSTREAM_TIMEOUT"');
    expect(body).not.toContain('"type":"done"');
    expect(mocks.finish).toHaveBeenCalledWith(expect.objectContaining({
      runId: "run1", status: "failed", failureReason: "UPSTREAM_TIMEOUT",
    }));
  });

  it("uses corrected memory and recent messages for a long conversation", async () => {
    mocks.memory.mockResolvedValue(oldMemory);
    mocks.history.mockResolvedValue(records(["旧事实：月薪 8600 元", "早期回复", "更正：月薪 9600 元", "已记录", "请按更正后的金额分析"]));
    const { body } = await chat();
    expect(body).toContain("收到");
    const input = mocks.stream.mock.calls[0][0] as { content: string }[];
    expect(input[0]?.content).toContain("月薪为 9600 元");
    expect(input.some((item) => item.content.includes("旧事实：月薪 8600 元"))).toBe(false);
    expect(input.at(-1)?.content).toBe("请按更正后的金额分析");
  });

  it("continues streaming if scheduling compaction fails", async () => {
    vi.stubEnv("CONVERSATION_MEMORY_COMPACTION_THRESHOLD", "0.02");
    mocks.history.mockResolvedValue(records(["劳动合同问题".repeat(80)]));
    mocks.enqueue.mockRejectedValue(new Error("worker unavailable"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { response, body } = await chat();
      expect(response.status).toBe(200);
      expect(body).toContain("收到");
      expect(mocks.enqueue).toHaveBeenCalled();
      expect(mocks.stream).toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });

  it("continues streaming with original history when synchronous compaction fails", async () => {
    mocks.history.mockResolvedValue(records(["劳动合同纠纷".repeat(200)]));
    mocks.enqueue.mockResolvedValue({ queued: true, taskId: "t1" });
    mocks.process.mockResolvedValue("failed");
    const { response, body } = await chat();
    expect(response.status).toBe(200);
    expect(body).toContain("收到");
    expect(mocks.process).toHaveBeenCalledWith("t1");
    expect(mocks.stream.mock.calls[0][0].at(-1)?.content).toContain("劳动合同纠纷");
  });

  it("uses raw history and leaves stored memory untouched when the feature is off", async () => {
    mocks.memoryEnabled.mockReturnValue(false);
    mocks.history.mockResolvedValue(records(["早期事实：杭州", "已记录", "现在继续咨询"]));
    const { body } = await chat();
    expect(body).toContain("收到");
    expect(mocks.memory).not.toHaveBeenCalled();
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.process).not.toHaveBeenCalled();
    const input = mocks.stream.mock.calls[0][0] as { content: string }[];
    expect(input.some((item) => item.content === "早期事实：杭州")).toBe(true);
  });

  it("falls back to bounded raw history when the feature is off and the conversation is long", async () => {
    mocks.memoryEnabled.mockReturnValue(false);
    mocks.history.mockResolvedValue(records(["最早的事实", "旧回复".repeat(300), "最后的问题"]));
    const { body } = await chat();
    expect(body).toContain("收到");
    const input = mocks.stream.mock.calls[0][0] as { content: string }[];
    expect(input[0]?.content).not.toContain("会话记忆");
    expect(input.some((item) => item.content === "最早的事实")).toBe(false);
    expect(input.at(-1)?.content).toBe("最后的问题");
    expect(mocks.memory).not.toHaveBeenCalled();
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });
});
