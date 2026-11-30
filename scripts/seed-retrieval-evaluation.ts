import "dotenv/config";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { prisma } from "../lib/db";

type Corpus = { version: string; documents: { sourceIdentifier: string; title: string; category: string; chunks: { sectionPath: string; article?: string; text: string }[] }[] };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

async function main() {
  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
  if (process.env.EVAL_SEED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(databaseUrl.hostname) || databaseUrl.port !== "5433") {
    throw new Error("合成数据仅允许在显式启用的本机 5433 独立评测数据库创建。");
  }
  const corpus = JSON.parse(await readFile(resolve("data/retrieval-evaluation/corpus.json"), "utf8")) as Corpus;
  const user = await prisma.user.upsert({ where: { email: "retrieval-eval@example.invalid" }, create: { id: "retrieval-eval-user", email: "retrieval-eval@example.invalid" }, update: {} });
  const knowledgeBase = await prisma.knowledgeBase.upsert({ where: { id: "retrieval-eval-kb" }, create: { id: "retrieval-eval-kb", name: "虚构检索评测资料", scope: "user", ownerId: user.id }, update: {} });
  for (const [documentIndex, source] of corpus.documents.entries()) {
    const documentId = `retrieval-eval-document-${documentIndex + 1}`;
    const normalizedContentHash = hash(source.chunks.map((chunk) => chunk.text).join("\n"));
    await prisma.document.upsert({
      where: { id: documentId },
      create: { id: documentId, knowledgeBaseId: knowledgeBase.id, uploadedByUserId: user.id, originalFilename: `${source.title}.txt`, title: source.title, sourceIdentifier: source.sourceIdentifier, sourceType: "synthetic", category: source.category, contentHash: normalizedContentHash, normalizedContentHash, status: "ready" },
      update: {},
    });
    const setId = `retrieval-eval-set-${documentIndex + 1}`;
    await prisma.documentChunkSet.upsert({
      where: { id: setId },
      create: { id: setId, documentId, normalizedContentHash, strategyVersion: corpus.version, status: "active", activatedAt: new Date() },
      update: {},
    });
    for (const [index, chunk] of source.chunks.entries()) {
      await prisma.documentChunk.upsert({
        where: { id: `retrieval-eval-chunk-${documentIndex + 1}-${index + 1}` },
        create: { id: `retrieval-eval-chunk-${documentIndex + 1}-${index + 1}`, documentId, chunkSetId: setId, ordinal: index + 1, text: chunk.text, sectionPath: chunk.sectionPath, locator: { article: chunk.article ?? null }, contentHash: hash(chunk.text), chunkStrategyVersion: corpus.version },
        update: {},
      });
    }
  }
  console.log(JSON.stringify({ userId: user.id, knowledgeBaseId: knowledgeBase.id, documentCount: corpus.documents.length }));
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
