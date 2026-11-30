import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  conversation: { findFirst: vi.fn(), update: vi.fn() },
  chatRun: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  message: { create: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: db }));

import {
  ChatRunServiceError,
  completeChatRun,
  createOrGetChatRun,
  finishChatRun,
} from "@/lib/services/chatRunService";

function installTransaction() {
  db.$transaction.mockImplementation(async (callback: (tx: typeof db) => unknown) => callback(db));
}

beforeEach(() => {
  vi.clearAllMocks();
  installTransaction();
  db.conversation.findFirst.mockResolvedValue({ id: "conversation-1" });
  db.chatRun.findUnique.mockResolvedValue(null);
  db.chatRun.findFirst.mockResolvedValue(null);
  db.message.create
    .mockResolvedValueOnce({ id: "user-message" })
    .mockResolvedValueOnce({ id: "assistant-message" });
  db.chatRun.create.mockResolvedValue({ id: "run-1", status: "generating" });
  db.conversation.update.mockResolvedValue({});
  db.message.update.mockResolvedValue({});
  db.chatRun.update.mockResolvedValue({});
});

describe("chatRunService", () => {
  it("在一个事务中创建用户消息、助手占位消息和生成任务", async () => {
    const result = await createOrGetChatRun({
      conversationId: "conversation-1", userId: "user-1", content: "请分析", clientRequestId: "request-1",
    });

    expect(result).toMatchObject({ kind: "created", run: { id: "run-1" } });
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(db.message.create).toHaveBeenNthCalledWith(1, expect.objectContaining({ data: expect.objectContaining({ role: "user", content: "请分析" }) }));
    expect(db.message.create).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: expect.objectContaining({ role: "assistant", content: "" }) }));
    expect(db.chatRun.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ conversationId: "conversation-1", clientRequestId: "request-1", status: "generating" }),
    }));
  });

  it("对相同会话和请求 ID 复用已有生成任务", async () => {
    const existing = { id: "run-existing", status: "completed", userMessage: {}, assistantMessage: {} };
    db.chatRun.findUnique.mockResolvedValue(existing);

    await expect(createOrGetChatRun({
      conversationId: "conversation-1", userId: "user-1", content: "请分析", clientRequestId: "request-1",
    })).resolves.toEqual({ kind: "existing", run: existing });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.message.create).not.toHaveBeenCalled();
  });

  it("拒绝同一会话中的第二个生成任务", async () => {
    db.chatRun.findFirst.mockResolvedValue({ id: "run-active" });

    await expect(createOrGetChatRun({
      conversationId: "conversation-1", userId: "user-1", content: "下一问", clientRequestId: "request-2",
    })).rejects.toMatchObject<Partial<ChatRunServiceError>>({ code: "CONFLICT" });
    expect(db.message.create).not.toHaveBeenCalled();
  });

  it("完成、取消和失败均更新占位消息和生成任务终态", async () => {
    db.chatRun.findUnique.mockResolvedValue({ assistantMessageId: "assistant-message" });

    await completeChatRun({ runId: "run-1", content: "完整回复" });
    await finishChatRun({ runId: "run-2", status: "cancelled", content: "部分回复" });
    await finishChatRun({ runId: "run-3", status: "failed", content: "", failureReason: "UPSTREAM_TIMEOUT" });

    expect(db.message.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ content: "完整回复" }) }));
    expect(db.chatRun.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "completed" }) }));
    expect(db.chatRun.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "cancelled" }) }));
    expect(db.chatRun.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "failed", failureReason: "UPSTREAM_TIMEOUT" }) }));
  });
});
