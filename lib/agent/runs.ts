import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db";
import { KnowledgeError } from "@/lib/knowledge/contracts";
import { requireCase, requireCaseMaterial } from "./cases";
import { makeTaskPlan, parseTaskPlan, runLimits } from "./plan";
import { executeAgentTool, inputDigest, registerAgentTool } from "./tools";

registerAgentTool({ name: "inspect-material", schema: z.object({}).strict(), async execute(_input, context) {
  return { status: "completed", summary: "已确认案件材料访问权限与处理状态。", sources: context.materialIds.map((documentId) => ({ documentId })) };
} });

export async function createAgentRun(userId: string, caseId: string, requestKey: string, materialIds: string[]) {
  await requireCase(userId, caseId);
  if (!requestKey || requestKey.length > 128) throw new KnowledgeError("请求标识无效。");
  if (!materialIds.length || materialIds.length > runLimits.maxSteps || new Set(materialIds).size !== materialIds.length) throw new KnowledgeError("请选择 1–8 份不重复的案件材料。");
  for (const id of materialIds) await requireCaseMaterial(userId, caseId, id);
  const steps = materialIds.map((documentId, ordinal) => ({ ordinal, toolName: "inspect-material", documentId, input: {} }));
  const plan = makeTaskPlan(caseId, materialIds, steps);
  const existing = await prisma.agentRun.findUnique({ where: { caseId_requestKey: { caseId, requestKey } } });
  if (existing) return getAgentRun(userId, caseId, existing.id);
  const run = await prisma.agentRun.create({ data: { caseId, userId, requestKey, plan: plan as Prisma.InputJsonValue,
    maxSteps: plan.limits.maxSteps, maxToolCalls: plan.limits.maxToolCalls, maxDurationMs: plan.limits.maxDurationMs, maxModelTokens: plan.limits.maxModelTokens,
    steps: { create: steps.map((step) => ({ ordinal: step.ordinal, toolName: step.toolName, inputDigest: inputDigest(step.input) })) } } });
  return getAgentRun(userId, caseId, run.id);
}

export async function getAgentRun(userId: string, caseId: string, runId: string) {
  await requireCase(userId, caseId);
  const run = await prisma.agentRun.findFirst({ where: { id: runId, caseId, userId }, include: { steps: { orderBy: { ordinal: "asc" } } } });
  if (!run) throw new KnowledgeError("运行不存在或无权访问。", 404);
  return run;
}

export async function cancelAgentRun(userId: string, caseId: string, runId: string) {
  await getAgentRun(userId, caseId, runId);
  await prisma.agentRun.updateMany({ where: { id: runId, userId, status: { in: ["pending", "running", "waiting_input", "failed"] } }, data: { status: "cancelled", completedAt: new Date(), leaseToken: null, leaseExpiresAt: null } });
  return getAgentRun(userId, caseId, runId);
}

export async function resumeAgentRun(userId: string, caseId: string, runId: string) {
  const run = await getAgentRun(userId, caseId, runId);
  if (!["waiting_input", "failed"].includes(run.status)) throw new KnowledgeError("当前运行不能恢复。", 409);
  await prisma.agentRun.updateMany({ where: { id: runId, status: run.status }, data: { status: "pending", failureCode: null, startedAt: new Date(), leaseToken: null, leaseExpiresAt: null } });
  return getAgentRun(userId, caseId, runId);
}

export async function advanceAgentRun(userId: string, caseId: string, runId: string) {
  const run = await getAgentRun(userId, caseId, runId);
  if (["completed", "cancelled", "limited"].includes(run.status)) return run;
  if (run.status === "waiting_input") throw new KnowledgeError("运行正在等待补充输入。", 409);
  const plan = parseTaskPlan(run.plan);
  if (plan.caseId !== caseId) throw new KnowledgeError("运行计划与案件不一致。", 422);
  const step = run.steps.find((item) => item.status !== "completed");
  if (!step) {
    await prisma.agentRun.updateMany({ where: { id: runId, status: { notIn: ["cancelled"] } }, data: { status: "completed", completedAt: new Date() } });
    return getAgentRun(userId, caseId, runId);
  }
  const elapsed = run.startedAt ? Date.now() - run.startedAt.getTime() : 0;
  if (elapsed >= run.maxDurationMs || run.usedModelTokens >= run.maxModelTokens || run.usedToolCalls >= run.maxToolCalls) {
    await prisma.agentRun.updateMany({ where: { id: runId, status: { notIn: ["completed", "cancelled"] } }, data: { status: "limited", failureCode: elapsed >= run.maxDurationMs ? "TIME_LIMIT" : run.usedModelTokens >= run.maxModelTokens ? "MODEL_BUDGET" : "TOOL_LIMIT", completedAt: new Date() } });
    return getAgentRun(userId, caseId, runId);
  }
  if (step.ordinal >= run.maxSteps) throw new KnowledgeError("步骤超出运行上限。", 422);
  if (step.status === "running" && step.leaseExpiresAt && step.leaseExpiresAt > new Date()) return run;
  if (step.attempts >= 2) {
    await prisma.agentRun.updateMany({ where: { id: runId, status: { not: "cancelled" } }, data: { status: "failed", failureCode: "RETRY_LIMIT" } });
    return getAgentRun(userId, caseId, runId);
  }
  const token = randomUUID();
  const leaseExpiresAt = new Date(Date.now() + 30_000);
  const claimed = await prisma.agentStep.updateMany({ where: { id: step.id, OR: [{ status: { in: ["pending", "failed"] } }, { status: "running", leaseExpiresAt: { lte: new Date() } }, { status: "running", leaseExpiresAt: null }] }, data: { status: "running", leaseToken: token, leaseExpiresAt, startedAt: new Date(), attempts: { increment: 1 } } });
  if (!claimed.count) return getAgentRun(userId, caseId, runId);
  const live = await prisma.agentRun.updateMany({ where: { id: runId, status: { in: ["pending", "running", "failed"] } }, data: { status: "running", startedAt: run.startedAt ?? new Date(), leaseToken: token, leaseExpiresAt } });
  if (!live.count) return getAgentRun(userId, caseId, runId);
  const planned = plan.steps[step.ordinal];
  if (!planned || planned.toolName !== step.toolName || inputDigest(planned.input) !== step.inputDigest) throw new KnowledgeError("步骤计划与记录不一致。", 422);
  const started = Date.now();
  try {
    if (planned.documentId) await requireCaseMaterial(userId, caseId, planned.documentId);
    const result = await executeAgentTool(step.toolName, planned.input, { userId, caseId, materialIds: planned.documentId ? [planned.documentId] : plan.materialIds }, planned.documentId);
    const current = await prisma.agentRun.findUnique({ where: { id: runId }, select: { status: true } });
    if (current?.status === "cancelled") return getAgentRun(userId, caseId, runId);
    const updated = await prisma.agentStep.updateMany({ where: { id: step.id, status: "running", leaseToken: token }, data: { status: result.status === "failed" ? "failed" : "completed", result: { status: result.status, summary: result.summary }, sourceRefs: result.sources as Prisma.InputJsonValue, failureCode: result.failureCode ?? null, durationMs: Date.now() - started, completedAt: new Date(), leaseToken: null, leaseExpiresAt: null } });
    if (updated.count) await prisma.agentRun.updateMany({ where: { id: runId, status: { not: "cancelled" } }, data: { usedToolCalls: { increment: 1 }, usedModelTokens: { increment: result.modelTokens ?? 0 }, status: result.failureCode === "NEED_INPUT" ? "waiting_input" : result.status === "failed" ? "failed" : "pending", failureCode: result.failureCode ?? null } });
  } catch (error) {
    const code = error instanceof KnowledgeError ? `TOOL_${error.status}` : "TOOL_ERROR";
    const updated = await prisma.agentStep.updateMany({ where: { id: step.id, status: "running", leaseToken: token }, data: { status: "failed", failureCode: code, durationMs: Date.now() - started, leaseToken: null, leaseExpiresAt: null } });
    if (updated.count) await prisma.agentRun.updateMany({ where: { id: runId, status: { not: "cancelled" } }, data: { status: "failed", failureCode: code, usedToolCalls: { increment: 1 } } });
  }
  return getAgentRun(userId, caseId, runId);
}
