import { advanceAgentRun, cancelAgentRun, getAgentRun, resumeAgentRun } from "@/lib/agent/runs";
import { KnowledgeError } from "@/lib/knowledge/contracts";
import { knowledgeApi, objectBody } from "@/lib/knowledge/api";

export const runtime = "nodejs";
type Context = { params: Promise<{ caseId: string; runId: string }> };
export function GET(request: Request, context: Context) {
  return knowledgeApi(request, async (userId) => { const { caseId, runId } = await context.params; return getAgentRun(userId, caseId, runId); });
}
export function POST(request: Request, context: Context) {
  return knowledgeApi(request, async (userId) => {
    const { caseId, runId } = await context.params;
    const body = await objectBody(request);
    if (Object.keys(body).some((key) => key !== "action")) throw new KnowledgeError("仅接受 action。");
    if (body.action === "advance") return advanceAgentRun(userId, caseId, runId);
    if (body.action === "resume") return resumeAgentRun(userId, caseId, runId);
    if (body.action === "cancel") return cancelAgentRun(userId, caseId, runId);
    throw new KnowledgeError("未知运行操作。");
  });
}
