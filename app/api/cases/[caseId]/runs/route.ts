import { createAgentRun } from "@/lib/agent/runs";
import { KnowledgeError } from "@/lib/knowledge/contracts";
import { knowledgeApi, objectBody } from "@/lib/knowledge/api";

export const runtime = "nodejs";
type Context = { params: Promise<{ caseId: string }> };
export function POST(request: Request, context: Context) {
  return knowledgeApi(request, async (userId) => {
    const body = await objectBody(request);
    if (Object.keys(body).some((key) => !["requestKey", "materialIds"].includes(key)) || typeof body.requestKey !== "string" || !Array.isArray(body.materialIds) || !body.materialIds.every((id) => typeof id === "string")) throw new KnowledgeError("运行请求参数无效。");
    return createAgentRun(userId, (await context.params).caseId, body.requestKey, body.materialIds);
  }, 201);
}
