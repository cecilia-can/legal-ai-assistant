import { prisma } from "@/lib/db";
import { KnowledgeError } from "@/lib/knowledge/contracts";
import { requireKnowledgeBase, uploadDocument } from "@/lib/knowledge/service";

export async function requireCase(userId: string, caseId: string) {
  const found = await prisma.case.findFirst({ where: { id: caseId, userId } });
  if (!found) throw new KnowledgeError("案件不存在或无权访问。", 404);
  return found;
}

export async function createCase(userId: string, input: Record<string, unknown>) {
  if (Object.keys(input).some((key) => !["title", "summary"].includes(key))) throw new KnowledgeError("案件参数不合法。");
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const summary = typeof input.summary === "string" ? input.summary.trim() : "";
  if (!title || title.length > 160 || summary.length > 20_000) throw new KnowledgeError("案件标题须为 1–160 字，案情摘要不超过 20000 字。");
  const row = await prisma.case.create({ data: { userId, title, summary: summary || null } });
  return { id: row.id, title: row.title, summary: row.summary, createdAt: row.createdAt, updatedAt: row.updatedAt };
}

export async function getCase(userId: string, caseId: string) {
  const row = await requireCase(userId, caseId);
  return { id: row.id, title: row.title, summary: row.summary, createdAt: row.createdAt, updatedAt: row.updatedAt };
}

export async function requireCaseMaterial(userId: string, caseId: string, documentId: string) {
  await requireCase(userId, caseId);
  const material = await prisma.caseMaterial.findUnique({ where: { caseId_documentId: { caseId, documentId } }, include: { document: { include: { knowledgeBase: true } } } });
  const doc = material?.document;
  if (!doc || !["system", "user"].includes(doc.knowledgeBase.scope) || (doc.knowledgeBase.scope === "user" && doc.knowledgeBase.ownerId !== userId)) {
    throw new KnowledgeError("案件材料不存在或无权访问。", 404);
  }
  if (doc.status !== "succeeded" || !doc.normalizedUri || (doc.extractionMethod === "ocr" && doc.reviewedNormalizedHash !== doc.normalizedContentHash)) {
    throw new KnowledgeError("案件材料尚未完成解析或审核。", 422);
  }
  return doc;
}

export async function attachMaterial(userId: string, caseId: string, documentId: string, ready = true) {
  await requireCase(userId, caseId);
  const doc = await prisma.document.findUnique({ where: { id: documentId }, include: { knowledgeBase: true } });
  if (!doc || (doc.knowledgeBase.scope !== "system" && !(doc.knowledgeBase.scope === "user" && doc.knowledgeBase.ownerId === userId))) {
    throw new KnowledgeError("文档不存在或无权访问。", 404);
  }
  if (ready && (doc.status !== "succeeded" || !doc.normalizedUri || (doc.extractionMethod === "ocr" && doc.reviewedNormalizedHash !== doc.normalizedContentHash))) {
    throw new KnowledgeError("文档尚未完成解析或审核。", 422);
  }
  const row = await prisma.caseMaterial.upsert({ where: { caseId_documentId: { caseId, documentId } }, create: { caseId, documentId }, update: {} });
  return { id: row.id, documentId: row.documentId, status: doc.status };
}

export async function uploadCaseMaterial(userId: string, caseId: string, file: { name: string; buffer: Buffer }) {
  await requireCase(userId, caseId);
  let kb = await prisma.knowledgeBase.findFirst({ where: { scope: "user", ownerId: userId, name: "案件材料" }, orderBy: { createdAt: "asc" } });
  if (!kb) kb = await prisma.knowledgeBase.create({ data: { scope: "user", ownerId: userId, name: "案件材料" } });
  await requireKnowledgeBase(userId, kb.id, true);
  const uploaded = await uploadDocument(userId, kb.id, file);
  await attachMaterial(userId, caseId, uploaded.documentId, false);
  return { ...uploaded, knowledgeBaseId: kb.id };
}

export async function listCaseMaterials(userId: string, caseId: string) {
  await requireCase(userId, caseId);
  const rows = await prisma.caseMaterial.findMany({ where: { caseId }, orderBy: { createdAt: "asc" }, include: { document: { include: { knowledgeBase: true } } } });
  return rows.map(({ document: doc, ...row }) => {
    const accessible = doc.knowledgeBase.scope === "system" || (doc.knowledgeBase.scope === "user" && doc.knowledgeBase.ownerId === userId);
    const ready = accessible && doc.status === "succeeded" && Boolean(doc.normalizedUri) && (doc.extractionMethod !== "ocr" || doc.reviewedNormalizedHash === doc.normalizedContentHash);
    return { id: row.id, documentId: row.documentId, createdAt: row.createdAt, title: accessible ? doc.title ?? doc.originalFilename : null,
      status: !accessible ? "unavailable" : ready ? "ready" : doc.status, error: !accessible ? "材料不可用。" : doc.errorMessage ? "文档处理失败，请查看知识库任务记录。" : null };
  });
}
