import OpenAI from "openai";
import { jsonError } from "@/lib/api/api-response";
import { encodeSseEvent, getSseResponseHeaders } from "@/lib/api/sse";
import { buildConversationContext, computeInputTokenStats, shouldScheduleMemoryCompaction } from "@/lib/ai/context";
import { logChatCompletion, logJailbreakBlocked } from "@/lib/ai/chatUsageLog";
import { getMaxInputTokens } from "@/lib/ai/tokenizer";
import { checkChatRateLimit, recordChatTokenUsage } from "@/lib/ai/rateLimit";
import { getJailbreakRejectionMessage, isLatestUserJailbreak } from "@/lib/ai/jailbreak";
import { AiConfigError, AiServiceError, createChatCompletionStream, createChatCompletionStreamWithOfficialSources, extractDeltaText, extractUsageFromChunk } from "@/lib/ai/client";
import { requireApiSession } from "@/lib/auth/require-api-session";
import { buildRagContext } from "@/lib/rag/context";
import { getRetrievalConfig, isRagEnabled } from "@/lib/rag/config";
import { verifyEvidenceSupport } from "@/lib/rag/evidence-verifier";
import { retrieveWithDiagnostics } from "@/lib/rag/retrieval";
import { getOfficialLawSearchConfig } from "@/lib/official-law/config";
import { searchOfficialLaw } from "@/lib/official-law/search";
import { decideRetrievalRoute } from "@/lib/ai/retrieval-route";
import { classifyChatIntent, clarificationMessage, routeFromIntent } from "@/lib/ai/intent";
import { isConversationMemoryEnabled, isConversationMemoryRecallEnabled } from "@/lib/memory/config";
import { buildConversationRecallContext, retrieveConversationRecall } from "@/lib/memory/recall";
import { enqueueMemoryCompaction, getConversationMemory, processMemoryCompactionTask } from "@/lib/memory/service";
import { ChatRunServiceError, completeChatRun, createOrGetChatRun, finishChatRun } from "@/lib/services/chatRunService";
import { MessageServiceError, listConversationMessagesForChat } from "@/lib/services/messageService";
import type { ChatApiMessage, ChatSource, ChatStreamEvent } from "@/types/chat";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const FIRST_TOKEN_TIMEOUT_MS = 15_000;
const IDLE_STREAM_TIMEOUT_MS = 30_000;
const TOTAL_STREAM_TIMEOUT_MS = 90_000;
const INSUFFICIENT_RAG_EVIDENCE_MESSAGE = "当前知识库没有足以支持回答的可靠资料。请补充更具体的法律问题、法条编号或上传相关材料后再试。";
const CLARIFICATION_PREFIX = "## 需要先确认\n\n";

function parseNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toChatApiMessages(records: Awaited<ReturnType<typeof listConversationMessagesForChat>>): ChatApiMessage[] {
  return records
    .filter((record) => (record.role === "user" || record.role === "assistant") && record.content.trim().length > 0)
    .map((record) => ({ role: record.role as "user" | "assistant", content: record.content }));
}

function sseResponse(
  start: (controller: ReadableStreamDefaultController<Uint8Array>) => Promise<void>,
  runId?: string,
) {
  const headers = new Headers(getSseResponseHeaders());
  if (runId) headers.set("X-Chat-Run-Id", runId);
  return new Response(new ReadableStream<Uint8Array>({ start }), {
    status: 200,
    headers,
  });
}

function streamError(message: string, code: "UPSTREAM_ERROR" | "UPSTREAM_TIMEOUT"): ChatStreamEvent {
  return { type: "error", message, code };
}

export async function POST(request: Request) {
  const session = await requireApiSession();
  if (session.error) return session.error;

  const body = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) return jsonError("请求体必须是 JSON 对象。", 400);

  const payload = body as Record<string, unknown>;
  const conversationId = parseNonEmptyString(payload.conversationId);
  const content = parseNonEmptyString(payload.content);
  const clientRequestId = parseNonEmptyString(payload.clientRequestId);
  if (!conversationId || !content || !clientRequestId) {
    return jsonError("conversationId、content 和 clientRequestId 不能为空。", 400);
  }
  if (clientRequestId.length > 128) return jsonError("clientRequestId 长度不能超过 128。", 400);

  const rateLimit = checkChatRateLimit(session.userId);
  if (!rateLimit.allowed) {
    return jsonError(rateLimit.reason === "requests" ? "请求过于频繁，请稍后再试。" : "已达到今日 token 使用上限，请明天再试。", 429);
  }

  let creation: Awaited<ReturnType<typeof createOrGetChatRun>>;
  try {
    creation = await createOrGetChatRun({ conversationId, userId: session.userId, content, clientRequestId });
  } catch (error) {
    if (error instanceof MessageServiceError) return jsonError(error.message, 404);
    if (error instanceof ChatRunServiceError) return jsonError(error.message, 409);
    console.error("POST /api/chat failed creating run:", error);
    return jsonError("无法创建生成任务，请稍后重试。", 500);
  }
  if (creation.kind === "existing") return jsonError("该请求已被处理，请刷新会话查看结果。", 409);
  const run = creation.run;

  let apiMessages: ChatApiMessage[];
  try {
    apiMessages = toChatApiMessages(await listConversationMessagesForChat(conversationId, session.userId));
  } catch (error) {
    await finishChatRun({ runId: run.id, status: "failed", content: "", failureReason: "UPSTREAM_ERROR" });
    console.error("POST /api/chat failed loading history:", error);
    return jsonError("无法加载会话历史，请稍后重试。", 500);
  }

  const latestUser = apiMessages.at(-1);
  if (!latestUser || latestUser.role !== "user") {
    await finishChatRun({ runId: run.id, status: "failed", content: "", failureReason: "UPSTREAM_ERROR" });
    return jsonError("缺少 user 消息，无法生成回复。", 400);
  }

  if (isLatestUserJailbreak(apiMessages)) {
    const rejection = getJailbreakRejectionMessage();
    await completeChatRun({ runId: run.id, content: rejection });
    logJailbreakBlocked({ conversationId, saved_input_tokens_est: computeInputTokenStats(apiMessages).local_trimmed_input });
    return sseResponse(async (controller) => {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode(encodeSseEvent({ type: "token", text: rejection })));
      controller.enqueue(encoder.encode(encodeSseEvent({ type: "done" })));
      controller.close();
    }, run.id);
  }

  // Classification is advisory and is validated before it affects retrieval.
  // An unavailable classifier never blocks chat: the existing deterministic
  // router remains the fail-safe behaviour.
  const classifiedIntent = await classifyChatIntent(latestUser.content);
  if (classifiedIntent.kind === "classified" && classifiedIntent.intent.needsClarification) {
    const clarification = `${CLARIFICATION_PREFIX}${clarificationMessage(classifiedIntent.intent)}\n\n当前系统只支持在知识库中选择已有文档，或直接粘贴相关条款；不会把未指定的文件自动当作对照对象。`;
    await completeChatRun({ runId: run.id, content: clarification });
    return sseResponse(async (controller) => {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode(encodeSseEvent({ type: "token", text: clarification })));
      controller.enqueue(encoder.encode(encodeSseEvent({ type: "done" })));
      controller.close();
    }, run.id);
  }

  const retrievalRoute = classifiedIntent.kind === "classified"
    ? routeFromIntent(classifiedIntent.intent)
    : decideRetrievalRoute(latestUser.content);
  let ragContext: string | undefined;
  let ragSources: ChatSource[] = [];
  if (isRagEnabled() && (retrievalRoute === "internal" || retrievalRoute === "both")) {
    try {
      const retrievalConfig = getRetrievalConfig();
      const retrieval = await retrieveWithDiagnostics({
        userId: session.userId,
        query: latestUser.content,
        ...(retrievalConfig.evidenceVerifierEnabled ? { evidenceCandidateLimit: retrievalConfig.candidatePool } : {}),
      });
      if (retrieval.diagnostics.confidence.decision === "insufficient-evidence") {
        await completeChatRun({ runId: run.id, content: INSUFFICIENT_RAG_EVIDENCE_MESSAGE });
        return sseResponse(async (controller) => {
          const encoder = new TextEncoder();
          controller.enqueue(encoder.encode(encodeSseEvent({ type: "token", text: INSUFFICIENT_RAG_EVIDENCE_MESSAGE })));
          controller.enqueue(encoder.encode(encodeSseEvent({ type: "done" })));
          controller.close();
        }, run.id);
      }
      if (retrievalConfig.evidenceVerifierEnabled) {
        const verification = await verifyEvidenceSupport(latestUser.content, retrieval.evidenceCandidates, retrievalConfig);
        if (verification.decision !== "supported") {
          await completeChatRun({ runId: run.id, content: INSUFFICIENT_RAG_EVIDENCE_MESSAGE });
          return sseResponse(async (controller) => {
            const encoder = new TextEncoder();
            controller.enqueue(encoder.encode(encodeSseEvent({ type: "token", text: INSUFFICIENT_RAG_EVIDENCE_MESSAGE })));
            controller.enqueue(encoder.encode(encodeSseEvent({ type: "done" })));
            controller.close();
          }, run.id);
        }
      }
      const evidence = buildRagContext(retrieval.results);
      ragContext = evidence?.content;
      ragSources = evidence?.sources ?? [];
    } catch (error) {
      await finishChatRun({ runId: run.id, status: "failed", content: "", failureReason: "UPSTREAM_ERROR" });
      console.error("POST /api/chat failed retrieving RAG context:", error);
      return jsonError("知识库检索暂时不可用，请稍后重试。", 503);
    }
  }

  let memory = null;
  let recall = null;
  if (isConversationMemoryEnabled()) {
    try {
      memory = await getConversationMemory(conversationId, session.userId);
      if (isConversationMemoryRecallEnabled()) {
        try {
          const results = await retrieveConversationRecall({
            conversationId,
            userId: session.userId,
            query: latestUser.content,
          });
          recall = buildConversationRecallContext(results);
        } catch (error) {
          // Recall is an optional enhancement; a failed index must not stop chat.
          console.error("POST /api/chat failed retrieving conversation recall:", error);
        }
      }
    } catch (error) {
      await finishChatRun({ runId: run.id, status: "failed", content: "", failureReason: "UPSTREAM_ERROR" });
      console.error("POST /api/chat failed loading conversation memory:", error);
      return jsonError("无法加载会话记忆，请稍后重试。", 500);
    }
  }

  const contextInput = { history: apiMessages, ragContext, memory, recall };
  let modelContext = buildConversationContext(contextInput);
  if (isConversationMemoryEnabled() && shouldScheduleMemoryCompaction(contextInput)) {
    try {
      const scheduled = await enqueueMemoryCompaction({ conversationId, userId: session.userId });
      if (scheduled.taskId && modelContext.tokenStats.local_full_input > getMaxInputTokens()) {
        await processMemoryCompactionTask(scheduled.taskId);
        memory = await getConversationMemory(conversationId, session.userId);
        modelContext = buildConversationContext({ ...contextInput, memory });
      }
    } catch (error) {
      // The durable task can be retried by the worker; normal chat remains available.
      console.error("POST /api/chat failed scheduling memory compaction:", error);
    }
  }

  const tokenStats = modelContext.tokenStats;
  if (!recordChatTokenUsage(session.userId, tokenStats.local_trimmed_input).allowed) {
    await finishChatRun({ runId: run.id, status: "failed", content: "", failureReason: "UPSTREAM_ERROR" });
    return jsonError("已达到今日 token 使用上限，请明天再试。", 429);
  }

  let upstream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
  const upstreamController = new AbortController();
  let timedOut = false;
  let firstTokenTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timedOut = true;
    upstreamController.abort();
  }, FIRST_TOKEN_TIMEOUT_MS);
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const totalTimer = setTimeout(() => {
    timedOut = true;
    upstreamController.abort();
  }, TOTAL_STREAM_TIMEOUT_MS);
  const abortFromClient = () => upstreamController.abort();
  request.signal.addEventListener("abort", abortFromClient, { once: true });
  try {
    const officialConfig = getOfficialLawSearchConfig();
    if (officialConfig.enabled && (retrievalRoute === "official" || retrievalRoute === "both")) {
      const official = await searchOfficialLaw(latestUser.content);
      if (official.sources.length) {
        const numbered = official.sources.map((source, index) => ({ ...source, number: ragSources.length + index + 1 }));
        ragSources = [...ragSources, ...numbered];
        upstream = await createChatCompletionStreamWithOfficialSources(modelContext.messages, numbered, { signal: upstreamController.signal });
      } else {
        upstream = await createChatCompletionStream(modelContext.messages, { signal: upstreamController.signal });
      }
    } else {
      upstream = await createChatCompletionStream(modelContext.messages, { signal: upstreamController.signal });
    }
  } catch (error) {
    clearTimeout(totalTimer);
    if (firstTokenTimer) clearTimeout(firstTokenTimer);
    request.signal.removeEventListener("abort", abortFromClient);
    const timeout = timedOut || (error instanceof Error && error.name === "APIConnectionTimeoutError");
    await finishChatRun({ runId: run.id, status: request.signal.aborted ? "cancelled" : "failed", content: "", failureReason: timeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR" });
    if (error instanceof AiConfigError) return jsonError(error.message, 500);
    if (error instanceof AiServiceError) return jsonError(error.message || "AI 服务不可用，请稍后重试。", error.status && error.status >= 400 && error.status < 600 ? error.status : 502);
    return jsonError("AI 服务不可用，请稍后重试。", 502);
  }

  return sseResponse(async (controller) => {
    const encoder = new TextEncoder();
    let text = "";
    let lastUsage: { prompt_tokens: number; completion_tokens: number } | null = null;
    let finishReason: string | null = null;
    try {
      if (ragSources.length) controller.enqueue(encoder.encode(encodeSseEvent({ type: "sources", sources: ragSources })));
      for await (const chunk of upstream) {
        if (request.signal.aborted) {
          await finishChatRun({ runId: run.id, status: "cancelled", content: text });
          controller.enqueue(encoder.encode(encodeSseEvent({ type: "cancelled" })));
          return;
        }
        const usage = extractUsageFromChunk(chunk);
        if (usage) lastUsage = usage;
        const reason = chunk.choices[0]?.finish_reason;
        if (reason) finishReason = reason;
        const delta = extractDeltaText(chunk);
        if (delta) {
          if (firstTokenTimer) {
            clearTimeout(firstTokenTimer);
            firstTokenTimer = null;
          }
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            timedOut = true;
            upstreamController.abort();
          }, IDLE_STREAM_TIMEOUT_MS);
          text += delta;
          controller.enqueue(encoder.encode(encodeSseEvent({ type: "token", text: delta })));
        }
      }
      if (!text.trim()) {
        console.warn(JSON.stringify({
          event: "chat_empty_model_response",
          conversationId,
          modelFinishReason: finishReason,
          completionTokens: lastUsage?.completion_tokens ?? null,
        }));
        await finishChatRun({ runId: run.id, status: "failed", content: "", failureReason: "UPSTREAM_ERROR" });
        controller.enqueue(encoder.encode(encodeSseEvent(streamError(
          "模型未返回可显示的回答；请增大聊天输出 token 上限后重试。",
          "UPSTREAM_ERROR",
        ))));
        return;
      }
      await completeChatRun({ runId: run.id, content: text, sources: ragSources });
      if (lastUsage) logChatCompletion({ conversationId, usage: lastUsage, local_full_input: tokenStats.local_full_input, local_trimmed_input: tokenStats.local_trimmed_input, saved_by_truncation_est: tokenStats.saved_by_truncation_est, contextLayers: tokenStats });
      controller.enqueue(encoder.encode(encodeSseEvent({ type: "done" })));
    } catch (error) {
      const cancelled = request.signal.aborted;
      const timeout = timedOut || (error instanceof Error && error.name === "APIConnectionTimeoutError");
      await finishChatRun({ runId: run.id, status: cancelled ? "cancelled" : "failed", content: text, failureReason: timeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR" });
      controller.enqueue(encoder.encode(cancelled ? encodeSseEvent({ type: "cancelled" }) : encodeSseEvent(streamError("流式响应中断，请稍后重试。", timeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR"))));
    } finally {
      clearTimeout(totalTimer);
      if (firstTokenTimer) clearTimeout(firstTokenTimer);
      if (idleTimer) clearTimeout(idleTimer);
      request.signal.removeEventListener("abort", abortFromClient);
      controller.close();
    }
  }, run.id);
}
