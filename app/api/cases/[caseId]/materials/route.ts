import { attachMaterial, listCaseMaterials, requireCase, uploadCaseMaterial } from "@/lib/agent/cases";
import { KnowledgeError } from "@/lib/knowledge/contracts";
import { knowledgeApi, objectBody, uploadedFile } from "@/lib/knowledge/api";

export const runtime = "nodejs";
type Context = { params: Promise<{ caseId: string }> };
export function GET(request: Request, context: Context) {
  return knowledgeApi(request, async (userId) => listCaseMaterials(userId, (await context.params).caseId));
}
export function POST(request: Request, context: Context) {
  return knowledgeApi(request, async (userId) => {
    const { caseId } = await context.params;
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      await requireCase(userId, caseId);
      return uploadCaseMaterial(userId, caseId, await uploadedFile(request));
    }
    const body = await objectBody(request);
    if (Object.keys(body).some((key) => key !== "documentId") || typeof body.documentId !== "string" || !body.documentId.trim()) {
      throw new KnowledgeError("仅接受 documentId。");
    }
    return attachMaterial(userId, caseId, body.documentId.trim());
  }, 201);
}
