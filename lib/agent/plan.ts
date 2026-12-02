import { z } from "zod";
import { KnowledgeError } from "@/lib/knowledge/contracts";

export const PLAN_VERSION = 1;
export const runLimits = { maxSteps: 8, maxToolCalls: 8, maxDurationMs: 120_000, maxModelTokens: 12_000 } as const;
export const planStepSchema = z.object({ ordinal: z.number().int().min(0).max(7), toolName: z.string().min(1).max(80), documentId: z.string().min(1).optional(), input: z.record(z.string(), z.unknown()).default({}) }).strict();
export const taskPlanSchema = z.object({ version: z.literal(PLAN_VERSION), caseId: z.string().min(1), materialIds: z.array(z.string().min(1)).max(20), steps: z.array(planStepSchema).max(runLimits.maxSteps), limits: z.object({ maxSteps: z.number().int().positive().max(runLimits.maxSteps), maxToolCalls: z.number().int().nonnegative().max(runLimits.maxToolCalls), maxDurationMs: z.number().int().positive().max(runLimits.maxDurationMs), maxModelTokens: z.number().int().nonnegative().max(runLimits.maxModelTokens) }).strict() }).strict();
export type TaskPlan = z.infer<typeof taskPlanSchema>;

export function makeTaskPlan(caseId: string, materialIds: string[], steps: z.input<typeof planStepSchema>[] = []): TaskPlan {
  if (new Set(materialIds).size !== materialIds.length || steps.some((step, i) => step.ordinal !== i)) throw new KnowledgeError("任务计划包含重复材料或无序步骤。");
  const parsed = taskPlanSchema.safeParse({ version: PLAN_VERSION, caseId, materialIds, steps, limits: runLimits });
  if (!parsed.success) throw new KnowledgeError("任务计划无效。");
  for (const step of parsed.data.steps) if (step.documentId && !materialIds.includes(step.documentId)) throw new KnowledgeError("步骤引用了计划之外的材料。", 403);
  return parsed.data;
}

export function parseTaskPlan(value: unknown): TaskPlan {
  const parsed = taskPlanSchema.safeParse(value);
  if (!parsed.success || parsed.data.steps.some((step, i) => step.ordinal !== i) || parsed.data.steps.some((step) => step.documentId && !parsed.data.materialIds.includes(step.documentId))) throw new KnowledgeError("任务计划数据无效。", 422);
  return parsed.data;
}
