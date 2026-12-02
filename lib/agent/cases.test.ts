import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  caseFind: vi.fn(), caseCreate: vi.fn(), materialFind: vi.fn(), materialUpsert: vi.fn(), materialMany: vi.fn(), docFind: vi.fn(), kbFind: vi.fn(), kbCreate: vi.fn(), upload: vi.fn(), requireKb: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: { case: { findFirst: mocks.caseFind, create: mocks.caseCreate }, caseMaterial: { findUnique: mocks.materialFind, upsert: mocks.materialUpsert, findMany: mocks.materialMany }, document: { findUnique: mocks.docFind }, knowledgeBase: { findFirst: mocks.kbFind, create: mocks.kbCreate } } }));
vi.mock("@/lib/knowledge/service", () => ({ requireKnowledgeBase: mocks.requireKb, uploadDocument: mocks.upload }));
import { attachMaterial, createCase, getCase, listCaseMaterials, requireCaseMaterial, uploadCaseMaterial } from "./cases";

const doc = { id: "d1", status: "succeeded", normalizedUri: "artifact", extractionMethod: "native", knowledgeBase: { scope: "user", ownerId: "owner" } };
beforeEach(() => { vi.clearAllMocks(); mocks.caseFind.mockResolvedValue({ id: "c1", userId: "owner", title: "测试案件" }); mocks.docFind.mockResolvedValue(doc); mocks.materialFind.mockResolvedValue({ document: doc }); mocks.materialUpsert.mockResolvedValue({ id: "m1", documentId: "d1" }); });

describe("案件归属和材料边界", () => {
  it("创建案件时仅接受明确字段", async () => {
    mocks.caseCreate.mockResolvedValue({ id: "c1", title: "测试案件", summary: null, createdAt: new Date(), updatedAt: new Date() });
    expect((await createCase("owner", { title: " 测试案件 " })).id).toBe("c1");
    expect(mocks.caseCreate).toHaveBeenCalledWith({ data: { userId: "owner", title: "测试案件", summary: null } });
    await expect(createCase("owner", { title: "x", userId: "victim" })).rejects.toThrow();
  });
  it("他人案件和他人文档均不可读", async () => {
    mocks.caseFind.mockResolvedValueOnce(null);
    await expect(getCase("other", "c1")).rejects.toMatchObject({ status: 404 });
    mocks.docFind.mockResolvedValueOnce({ ...doc, knowledgeBase: { scope: "user", ownerId: "victim" } });
    await expect(attachMaterial("owner", "c1", "d1")).rejects.toMatchObject({ status: 404 });
  });
  it("每次读取都复核关联、权限和就绪状态", async () => {
    expect((await requireCaseMaterial("owner", "c1", "d1")).id).toBe("d1");
    mocks.materialFind.mockResolvedValueOnce(null);
    await expect(requireCaseMaterial("owner", "c1", "d1")).rejects.toMatchObject({ status: 404 });
    mocks.materialFind.mockResolvedValueOnce({ document: { ...doc, status: "failed" } });
    await expect(requireCaseMaterial("owner", "c1", "d1")).rejects.toMatchObject({ status: 422 });
  });
  it("材料导入复用知识库上传，并显示待处理状态", async () => {
    mocks.kbFind.mockResolvedValue({ id: "kb1", scope: "user", ownerId: "owner" });
    mocks.upload.mockResolvedValue({ documentId: "d1", taskId: "t1" });
    expect(await uploadCaseMaterial("owner", "c1", { name: "case.txt", buffer: Buffer.from("正文") })).toMatchObject({ documentId: "d1", knowledgeBaseId: "kb1" });
    expect(mocks.upload).toHaveBeenCalled();
    mocks.materialMany.mockResolvedValue([{ id: "m1", documentId: "d1", createdAt: new Date(), document: { ...doc, status: "pending", title: "case.txt" } }]);
    expect(await listCaseMaterials("owner", "c1")).toMatchObject([{ status: "pending" }]);
    mocks.materialMany.mockResolvedValue([{ id: "m1", documentId: "d1", createdAt: new Date(), document: { ...doc, status: "failed", errorMessage: "sensitive path" } }]);
    expect(await listCaseMaterials("owner", "c1")).toMatchObject([{ status: "failed", error: "文档处理失败，请查看知识库任务记录。" }]);
  });
});
