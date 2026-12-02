import { createHash } from "node:crypto";
import { z } from "zod";
import { KnowledgeError } from "@/lib/knowledge/contracts";
import { requireCaseMaterial } from "./cases";

export type ToolSource = { documentId?: string; sectionPath?: string; pageFrom?: number; pageTo?: number; url?: string };
export type ToolResult = { status: "completed" | "empty" | "failed"; summary: string; sources: ToolSource[]; failureCode?: string; modelTokens?: number };
export type ToolContext = { userId: string; caseId: string; materialIds: string[] };
export type RegisteredTool = { name: string; schema: z.ZodType<Record<string, unknown>>; execute: (input: Record<string, unknown>, context: ToolContext) => Promise<ToolResult> };
const registry = new Map<string, RegisteredTool>();

export function registerAgentTool(tool: RegisteredTool) {
  if (registry.has(tool.name)) throw new KnowledgeError("工具名称重复。", 409);
  registry.set(tool.name, tool);
}

export function inputDigest(input: Record<string, unknown>) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export async function executeAgentTool(name: string, input: unknown, context: ToolContext, documentId?: string): Promise<ToolResult> {
  const tool = registry.get(name);
  if (!tool) throw new KnowledgeError("工具未注册。", 422);
  const parsed = tool.schema.safeParse(input);
  if (!parsed.success) throw new KnowledgeError("工具参数无效。", 422);
  if (documentId) {
    if (!context.materialIds.includes(documentId)) throw new KnowledgeError("材料不在计划范围内。", 403);
    await requireCaseMaterial(context.userId, context.caseId, documentId);
  }
  const result = await tool.execute(parsed.data, context);
  if (!["completed", "empty", "failed"].includes(result.status) || !Array.isArray(result.sources)) throw new KnowledgeError("工具结果无效。", 502);
  for (const source of result.sources) if (source.documentId) {
    if (!context.materialIds.includes(source.documentId)) throw new KnowledgeError("工具结果包含越权来源。", 403);
    await requireCaseMaterial(context.userId, context.caseId, source.documentId);
  }
  return result;
}
