import "dotenv/config";

import assert from "node:assert/strict";
import { prisma } from "../lib/db";
import { retrieveKeywordChunks } from "../lib/rag/keyword";
import { retrieveRelevantChunks, retrieveWithDiagnostics } from "../lib/rag/hybrid";

async function main() {
  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1"].includes(databaseUrl.hostname) || databaseUrl.port !== "5433") throw new Error("仅在本机 5433 独立评测数据库执行隔离验证。");
  const other = await prisma.user.upsert({ where: { email: "retrieval-eval-other@example.invalid" }, create: { id: "retrieval-eval-other", email: "retrieval-eval-other@example.invalid" }, update: {} });
  const ownerResults = await retrieveKeywordChunks({ userId: "retrieval-eval-user", query: "违约金", knowledgeBaseId: "retrieval-eval-kb" });
  assert.ok(ownerResults.some((row) => row.sourceIdentifier === "eval:sample-contract:v1"));
  assert.deepEqual(await retrieveKeywordChunks({ userId: other.id, query: "违约金" }), []);
  await assert.rejects(retrieveKeywordChunks({ userId: other.id, query: "违约金", knowledgeBaseId: "retrieval-eval-kb" }), /知识库不存在或无权访问/);
  assert.deepEqual(await retrieveKeywordChunks({ userId: "retrieval-eval-user", query: "违约金", category: "不存在" }), []);
  await prisma.knowledgeBase.upsert({ where: { id: "retrieval-eval-system-kb" }, create: { id: "retrieval-eval-system-kb", name: "虚构公共资料", scope: "system" }, update: {} });
  assert.deepEqual(await retrieveKeywordChunks({ userId: other.id, query: "违约金", knowledgeBaseId: "retrieval-eval-system-kb" }), []);
  const query = { userId: "retrieval-eval-user", knowledgeBaseId: "retrieval-eval-kb", query: "第十二条通知期限", limit: 3 };
  const chatResults = await retrieveRelevantChunks(query);
  const debugResults = await retrieveWithDiagnostics(query);
  assert.deepEqual(chatResults.map((row) => row.chunkId), debugResults.results.map((row) => row.chunkId));
  console.log("双用户隔离、系统库读取、私有库越权拒绝、分类过滤及聊天/调试同管线通过。");
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
