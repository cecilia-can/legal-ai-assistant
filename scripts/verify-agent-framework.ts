import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../lib/db";
import { createCase, getCase, listCaseMaterials, requireCaseMaterial, uploadCaseMaterial } from "../lib/agent/cases";
import { advanceAgentRun, createAgentRun, getAgentRun } from "../lib/agent/runs";
import { claimTask, processTask } from "../lib/knowledge/worker";

const verificationId = randomUUID();
const base = path.resolve("data", "agent-verification");
const root = path.join(base, verificationId);
if (!root.startsWith(base + path.sep)) throw new Error("验收目录超出预期范围。");
process.env.DOCUMENT_UPLOAD_ROOT = path.join(root, "originals");
process.env.DOCUMENT_ARTIFACT_ROOT = path.join(root, "artifacts");
async function main() {
let userId: string | null = null;
let otherId: string | null = null;
try {
  const owner = await prisma.user.create({ data: { email: `agent-${verificationId}@example.invalid` } });
  const other = await prisma.user.create({ data: { email: `agent-other-${verificationId}@example.invalid` } });
  userId = owner.id; otherId = other.id;
  const item = await createCase(owner.id, { title: "验收案件", summary: "验证材料与执行边界。" });
  await assert.rejects(getCase(other.id, item.id));
  const uploaded = await uploadCaseMaterial(owner.id, item.id, { name: "验收材料.txt", buffer: Buffer.from("案件测试资料：一份文本证据。") });
  await assert.rejects(requireCaseMaterial(owner.id, item.id, uploaded.documentId));
  const task = await claimTask(uploaded.documentId);
  assert.ok(task, "解析任务应可领取");
  await processTask(task);
  assert.equal((await requireCaseMaterial(owner.id, item.id, uploaded.documentId)).id, uploaded.documentId);
  assert.equal((await listCaseMaterials(owner.id, item.id))[0].status, "ready");
  const first = await createAgentRun(owner.id, item.id, verificationId, [uploaded.documentId]);
  const duplicate = await createAgentRun(owner.id, item.id, verificationId, [uploaded.documentId]);
  assert.equal(first.id, duplicate.id);
  await assert.rejects(getAgentRun(other.id, item.id, first.id));
  await advanceAgentRun(owner.id, item.id, first.id);
  const completed = await advanceAgentRun(owner.id, item.id, first.id);
  assert.equal(completed.status, "completed");
  assert.equal(completed.steps.length, 1);
  assert.equal(completed.steps[0].status, "completed");
  console.log("案件创建、文本上传与解析、材料隔离、幂等运行、步骤完成：通过");
} finally {
  if (userId) await prisma.user.delete({ where: { id: userId } });
  if (otherId) await prisma.user.delete({ where: { id: otherId } });
  await prisma.$disconnect();
  await rm(root, { recursive: true, force: true });
}
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
