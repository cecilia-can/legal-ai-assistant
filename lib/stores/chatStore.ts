/**
 * 聊天消息客户端状态：按会话存储消息、发起流式 AI 请求、处理 SSE 增量更新。
 * 流式结束后（done 或 abort 且有内容）经消息 API 持久化；切换会话时可从 DB 加载历史。
 */
import {
  API_SUCCESS_CODE,
  isApiResponse,
  parseApiResponse,
  readApiMessage,
} from "@/lib/api/api-response";
import { apiFetch } from "@/lib/api/client-fetch";
import { consumeSseStream } from "@/lib/api/sse";
import { createDisplayQueue } from "@/lib/streaming/displayQueue";
import type {
  ChatMessage,
  MessageJson,
  MessageListData,
  MessageRole,
} from "@/types/chat";
import { create } from "zustand";

export type ChatGenerationStatus =
  | "generating"
  | "completed"
  | "cancelled"
  | "failed";

export type ChatGenerationState = {
  runId: string | null;
  status: ChatGenerationStatus;
  failureReason: string | null;
  retryContent: string;
};

interface ChatState {
  /** 按 conversationId 索引的消息列表 */
  messagesByConversation: Record<string, ChatMessage[]>;
  /** 正在接收 SSE 的会话。不同会话可以同时生成。 */
  streamingConversationIds: Record<string, true>;
  /** 服务端生成任务 ID，按会话保存。 */
  streamingRunIdByConversation: Record<string, string | null>;
  /** 服务端生成任务的终态与可执行恢复信息，按会话保存。 */
  generationByConversation: Record<string, ChatGenerationState>;
  /** 正在从 API 加载历史的会话 ID */
  loadingConversationId: string | null;
  /** 正在加载更早历史消息的会话 ID */
  loadingOlderConversationId: string | null;
  /** 按会话保存更早消息的分页游标；null 表示没有更多历史 */
  nextCursorByConversation: Record<string, string | null>;
  /** 加载更早历史失败时的独立错误，避免覆盖发送/初始加载错误 */
  olderMessagesError: string | null;
  /** 正在删除的消息 ID */
  deletingMessageId: string | null;
  error: string | null;
  loadMessages: (
    conversationId: string,
    options?: { force?: boolean },
  ) => Promise<void>;
  loadOlderMessages: (conversationId: string) => Promise<void>;
  sendMessage: (conversationId: string, content: string) => Promise<void>;
  retryFailedMessage: (conversationId: string) => Promise<void>;
  abortStream: (conversationId: string) => void;
  regenerateMessage: (
    conversationId: string,
    assistantMessageId: string,
  ) => Promise<void>;
  deleteMessage: (
    conversationId: string,
    messageId: string,
  ) => Promise<void>;
  clearConversationMessages: (conversationId: string) => void;
  clearError: () => void;
  /** 新建空会话时预置空列表，避免无意义的加载骨架与重复请求 */
  seedEmptyConversation: (conversationId: string) => void;
}

const abortControllers = new Map<string, AbortController>();
const displayQueues = new Map<
  string,
  ReturnType<typeof createDisplayQueue>
>();

function createMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function toChatMessage(raw: MessageJson): ChatMessage {
  const role: MessageRole =
    raw.role === "user" || raw.role === "assistant" || raw.role === "system"
      ? raw.role
      : "assistant";

  return {
    id: raw.id,
    role,
    content: raw.content,
    sources: raw.sources,
    createdAt: new Date(raw.createdAt),
  };
}

function appendAssistantChunk(
  set: (
    partial:
      | ChatState
      | Partial<ChatState>
      | ((state: ChatState) => ChatState | Partial<ChatState>),
  ) => void,
  conversationId: string,
  assistantMessageId: string,
  chunk: string,
) {
  set((state) => {
    const messages = state.messagesByConversation[conversationId];
    if (!messages?.length) {
      return state;
    }

    const updated = messages.map((message) =>
      message.id === assistantMessageId
        ? { ...message, content: message.content + chunk }
        : message,
    );

    return {
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: updated,
      },
    };
  });
}

function clearStreamingIfMatch(
  set: (
    partial:
      | ChatState
      | Partial<ChatState>
      | ((state: ChatState) => ChatState | Partial<ChatState>),
  ) => void,
  conversationId: string,
) {
  set((state) => {
    if (!state.streamingConversationIds[conversationId]) {
      return state;
    }

    const streamingConversationIds = { ...state.streamingConversationIds };
    const streamingRunIdByConversation = {
      ...state.streamingRunIdByConversation,
    };
    delete streamingConversationIds[conversationId];
    delete streamingRunIdByConversation[conversationId];

    return { streamingConversationIds, streamingRunIdByConversation };
  });
}

export const useChatStore = create<ChatState>((set, get) => ({
  messagesByConversation: {},
  streamingConversationIds: {},
  streamingRunIdByConversation: {},
  generationByConversation: {},
  loadingConversationId: null,
  loadingOlderConversationId: null,
  nextCursorByConversation: {},
  olderMessagesError: null,
  deletingMessageId: null,
  error: null,

  loadMessages: async (conversationId, options) => {
    if (!options?.force && Object.hasOwn(get().messagesByConversation, conversationId)) {
      return;
    }

    if (get().loadingConversationId === conversationId) {
      return;
    }

    set({ loadingConversationId: conversationId, error: null });

    try {
      const response = await apiFetch(
        `/api/conversations/${conversationId}/messages`,
      );
      const payload = await parseApiResponse<MessageListData>(response);

      if (!response.ok || payload.code !== API_SUCCESS_CODE || !payload.data) {
        throw new Error(readApiMessage(payload, "加载消息失败，请稍后重试。"));
      }

      const data = payload.data;
      const items = data.items.map(toChatMessage);

      set((state) => {
        if (!options?.force && Object.hasOwn(state.messagesByConversation, conversationId)) {
          return { loadingConversationId: null };
        }

        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: items,
          },
          nextCursorByConversation: {
            ...state.nextCursorByConversation,
            [conversationId]: data.nextCursor,
          },
          loadingConversationId: null,
        };
      });
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        set((state) => ({
          loadingConversationId:
            state.loadingConversationId === conversationId
              ? null
              : state.loadingConversationId,
        }));
        return;
      }

      const message =
        error instanceof Error ? error.message : "加载消息失败，请稍后重试。";

      set((state) => ({
        error: message,
        loadingConversationId:
          state.loadingConversationId === conversationId
            ? null
            : state.loadingConversationId,
      }));
    }
  },

  loadOlderMessages: async (conversationId) => {
    const cursor = get().nextCursorByConversation[conversationId];
    if (!cursor || get().loadingOlderConversationId === conversationId) {
      return;
    }

    set({ loadingOlderConversationId: conversationId, olderMessagesError: null });

    try {
      const params = new URLSearchParams({ cursor });
      const response = await apiFetch(
        `/api/conversations/${conversationId}/messages?${params.toString()}`,
      );
      const payload = await parseApiResponse<MessageListData>(response);

      if (!response.ok || payload.code !== API_SUCCESS_CODE || !payload.data) {
        throw new Error(readApiMessage(payload, "加载更早消息失败，请稍后重试。"));
      }

      const data = payload.data;
      const olderItems = data.items.map(toChatMessage);

      set((state) => {
        const current = state.messagesByConversation[conversationId] ?? [];
        const existingIds = new Set(current.map((message) => message.id));
        const uniqueOlderItems = olderItems.filter(
          (message) => !existingIds.has(message.id),
        );

        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: [...uniqueOlderItems, ...current],
          },
          nextCursorByConversation: {
            ...state.nextCursorByConversation,
            [conversationId]: data.nextCursor,
          },
          loadingOlderConversationId: null,
          olderMessagesError: null,
          error: null,
        };
      });
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        set((state) => ({
          loadingOlderConversationId:
            state.loadingOlderConversationId === conversationId
              ? null
              : state.loadingOlderConversationId,
        }));
        return;
      }

      set((state) => ({
        olderMessagesError:
          error instanceof Error
            ? error.message
            : "加载更早消息失败，请稍后重试。",
        loadingOlderConversationId:
          state.loadingOlderConversationId === conversationId
            ? null
            : state.loadingOlderConversationId,
      }));
    }
  },

  sendMessage: async (conversationId, content) => {
    const trimmed = content.trim();
    if (!trimmed) {
      return;
    }

    // 同一会话只保留一条流；其他会话的生成不受影响。
    get().abortStream(conversationId);

    const now = new Date();
    const userMessage: ChatMessage = {
      id: createMessageId("user"),
      role: "user",
      content: trimmed,
      createdAt: now,
    };

    const assistantMessage: ChatMessage = {
      id: createMessageId("assistant"),
      role: "assistant",
      content: "",
      createdAt: now,
    };

    const previousMessages = get().messagesByConversation[conversationId] ?? [];
    const nextMessages = [...previousMessages, userMessage, assistantMessage];

    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: nextMessages,
      },
      streamingConversationIds: {
        ...state.streamingConversationIds,
        [conversationId]: true,
      },
      streamingRunIdByConversation: {
        ...state.streamingRunIdByConversation,
        [conversationId]: null,
      },
      generationByConversation: {
        ...state.generationByConversation,
        [conversationId]: {
          runId: null,
          status: "generating",
          failureReason: null,
          retryContent: trimmed,
        },
      },
      error: null,
    }));

    const controller = new AbortController();
    const clientRequestId = crypto.randomUUID();
    abortControllers.set(conversationId, controller);
    const clearCurrentStreaming = () => {
      if (abortControllers.get(conversationId) === controller) {
        clearStreamingIfMatch(set, conversationId);
      }
    };

    const displayQueue = createDisplayQueue(
      (chunk) => {
        appendAssistantChunk(set, conversationId, assistantMessage.id, chunk);
      },
      () => {
        if (displayQueues.get(conversationId) === displayQueue) {
          displayQueues.delete(conversationId);
        }

        clearCurrentStreaming();
      },
    );

    displayQueues.set(conversationId, displayQueue);

    try {
      const response = await apiFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          content: trimmed,
          clientRequestId,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let message = "AI 回复失败，请稍后重试。";

        try {
          const payload: unknown = await response.json();
          if (isApiResponse(payload)) {
            message = readApiMessage(payload, message);
          }
        } catch {
          // ignore JSON parse errors
        }

        throw new Error(message);
      }

      if (!response.body) {
        throw new Error("AI 响应无效。");
      }

      const runId = response.headers.get("X-Chat-Run-Id");
      set((state) => ({
        streamingRunIdByConversation: {
          ...state.streamingRunIdByConversation,
          [conversationId]: runId,
        },
        generationByConversation: {
          ...state.generationByConversation,
          [conversationId]: {
            ...state.generationByConversation[conversationId],
            runId,
            status: "generating",
          },
        },
      }));

      const reader = response.body.getReader();

      const streamResult = await consumeSseStream(
        reader,
        (event) => {
          if (
            controller.signal.aborted ||
            abortControllers.get(conversationId) !== controller
          ) {
            return;
          }

          if (event.type === "token") {
            displayQueue.enqueue(event.text);
            return;
          }

          if (event.type === "error") {
            throw new Error(event.message);
          }
        },
        { signal: controller.signal },
      );

      if (
        !controller.signal.aborted &&
        !streamResult.receivedDone &&
        !streamResult.receivedCancelled
      ) {
        throw new Error("流式响应意外结束，请重试。");
      }

      if (!controller.signal.aborted && streamResult.receivedDone) {
        displayQueue.markNetworkDone();
        displayQueue.flushSync();
        clearCurrentStreaming();
        set((state) => ({
          generationByConversation: {
            ...state.generationByConversation,
            [conversationId]: {
              ...state.generationByConversation[conversationId],
              status: "completed",
              failureReason: null,
            },
          },
        }));
      } else {
        displayQueue.flushSync();
        displayQueue.cancel();
        clearCurrentStreaming();
        set((state) => ({
          generationByConversation: {
            ...state.generationByConversation,
            [conversationId]: {
              ...state.generationByConversation[conversationId],
              status: "cancelled",
              failureReason: null,
            },
          },
        }));
      }
      await get().loadMessages(conversationId, { force: true });
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        displayQueue.cancel();
        clearCurrentStreaming();
        return;
      }

      if (controller.signal.aborted) {
        displayQueue.flushSync();
        displayQueue.cancel();
        clearCurrentStreaming();
        if (!abortControllers.has(conversationId)) {
          await get().loadMessages(conversationId, { force: true });
        }
        return;
      }

      displayQueue.cancel();
      const message =
        error instanceof Error ? error.message : "AI 回复失败，请稍后重试。";

      set((state) => {
        const messages = state.messagesByConversation[conversationId] ?? [];
        const withoutEmptyAssistant = messages.filter(
          (item) =>
            !(item.id === assistantMessage.id && item.content.length === 0),
        );

        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: withoutEmptyAssistant,
          },
          error: message,
          ...(abortControllers.get(conversationId) === controller
            ? (() => {
                const streamingConversationIds = {
                  ...state.streamingConversationIds,
                };
                const streamingRunIdByConversation = {
                  ...state.streamingRunIdByConversation,
                };
                delete streamingConversationIds[conversationId];
                delete streamingRunIdByConversation[conversationId];
                return { streamingConversationIds, streamingRunIdByConversation };
              })()
            : {}),
          generationByConversation: {
            ...state.generationByConversation,
            [conversationId]: {
              ...state.generationByConversation[conversationId],
              status: "failed",
              failureReason: message,
            },
          },
        };
      });
      await get().loadMessages(conversationId, { force: true });
    } finally {
      if (abortControllers.get(conversationId) === controller) {
        abortControllers.delete(conversationId);
      }

      if (displayQueues.get(conversationId) === displayQueue) {
        displayQueues.delete(conversationId);
      }
    }
  },

  retryFailedMessage: async (conversationId) => {
    const generation = get().generationByConversation[conversationId];
    if (!generation?.retryContent) {
      return;
    }

    await get().sendMessage(conversationId, generation.retryContent);
  },

  abortStream: (conversationId) => {
    abortControllers.get(conversationId)?.abort();
    abortControllers.delete(conversationId);

    // 先冲刷展示队列，避免 abort 丢掉已收到但未上屏的 token。
    const displayQueue = displayQueues.get(conversationId);
    displayQueue?.flushSync();
    displayQueue?.cancel();
    displayQueues.delete(conversationId);
    clearStreamingIfMatch(set, conversationId);
    set((state) => {
      const generation = state.generationByConversation[conversationId];
      if (!generation || generation.status !== "generating") {
        return state;
      }

      return {
        generationByConversation: {
          ...state.generationByConversation,
          [conversationId]: {
            ...generation,
            status: "cancelled",
            failureReason: null,
          },
        },
      };
    });
  },

  regenerateMessage: async (conversationId, assistantMessageId) => {
    get().abortStream(conversationId);

    const messages = get().messagesByConversation[conversationId] ?? [];
    const assistantIndex = messages.findIndex(
      (message) => message.id === assistantMessageId,
    );

    if (assistantIndex < 0) {
      return;
    }

    const assistant = messages[assistantIndex];
    if (assistant.role !== "assistant" || !assistant.content.trim()) {
      return;
    }

    const userIndex = assistantIndex - 1;
    const userMessage = messages[userIndex];
    if (!userMessage || userMessage.role !== "user") {
      return;
    }

    // 保留原回答。新的候选回复作为新的对话轮次生成，避免生成失败时丢失历史。
    await get().sendMessage(conversationId, userMessage.content);
    return;
  },

  deleteMessage: async (conversationId, messageId) => {
    if (get().deletingMessageId) {
      return;
    }

    const previous = get().messagesByConversation[conversationId] ?? [];
    const targetIndex = previous.findIndex(
      (message) => message.id === messageId,
    );
    if (targetIndex < 0) {
      return;
    }

    const target = previous[targetIndex];

    // 乐观更新：先从 UI 移除，失败再回滚（减轻 Neon 远程延迟体感）
    set({
      deletingMessageId: messageId,
      error: null,
      messagesByConversation: {
        ...get().messagesByConversation,
        [conversationId]: previous.filter(
          (message) => message.id !== messageId,
        ),
      },
    });

    try {
      const response = await apiFetch(
        `/api/conversations/${conversationId}/messages/${messageId}`,
        { method: "DELETE" },
      );
      const payload = await parseApiResponse<null>(response);

      if (!response.ok || payload.code !== API_SUCCESS_CODE) {
        throw new Error(readApiMessage(payload, "删除消息失败，请稍后重试。"));
      }

      set({ deletingMessageId: null });
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        set({ deletingMessageId: null });
        return;
      }

      const message =
        error instanceof Error ? error.message : "删除消息失败，请稍后重试。";
      set((state) => {
        const current = state.messagesByConversation[conversationId] ?? [];
        const restored = [...current];
        restored.splice(Math.min(targetIndex, restored.length), 0, target);

        return {
          error: message,
          deletingMessageId: null,
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: restored,
          },
        };
      });
    }
  },

  clearConversationMessages: (conversationId) => {
    set((state) => {
      const next = { ...state.messagesByConversation };
      delete next[conversationId];
      const nextCursors = { ...state.nextCursorByConversation };
      delete nextCursors[conversationId];

      return {
        messagesByConversation: next,
        nextCursorByConversation: nextCursors,
      };
    });
  },

  clearError: () => {
    set({ error: null, olderMessagesError: null });
  },

  seedEmptyConversation: (conversationId) => {
    set((state) => {
      if (Object.hasOwn(state.messagesByConversation, conversationId)) {
        return state;
      }

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: [],
        },
        nextCursorByConversation: {
          ...state.nextCursorByConversation,
          [conversationId]: null,
        },
      };
    });
  },
}));

export function getConversationMessages(
  messagesByConversation: Record<string, ChatMessage[]>,
  conversationId: string | null,
): ChatMessage[] {
  if (!conversationId) {
    return [];
  }

  return messagesByConversation[conversationId] ?? [];
}
