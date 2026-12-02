import { knowledgeApi } from "@/lib/knowledge/api";
import { getCase } from "@/lib/agent/cases";

export const runtime = "nodejs";
type Context = { params: Promise<{ caseId: string }> };
export function GET(request: Request, context: Context) {
  return knowledgeApi(request, async (userId) => getCase(userId, (await context.params).caseId));
}
