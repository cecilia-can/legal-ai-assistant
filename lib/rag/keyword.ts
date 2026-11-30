import { Prisma } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db";
import { assertKnowledgeBaseAccess } from "./access";
import { getEmbeddingConfig } from "./config";
import { candidateConditions, toRetrievalResult, type RetrievalQuery, type RetrievalResult } from "./retrieval-db";

export function extractKeywordTerms(query: string): string[] {
  const normalized = query.normalize("NFKC").slice(0, 500);
  const articles = normalized.match(/第[一二三四五六七八九十百千万零〇0-9]{1,12}条/g) ?? [];
  const segments = normalized.replace(/第[一二三四五六七八九十百千万零〇0-9]{1,12}条/g, " ").replace(/的/g, " ").match(/[\p{Script=Han}]{3,}|[a-zA-Z0-9]{3,}/gu) ?? [];
  const terms: string[] = [...articles];
  for (const segment of segments) {
    if (/^[a-zA-Z0-9]+$/.test(segment)) {
      terms.push(segment.toLowerCase());
    } else {
      for (let index = 0; index <= segment.length - 3; index++) terms.push(segment.slice(index, index + 3));
      if (segment.length <= 4) for (let index = 0; index <= segment.length - 2; index++) terms.push(segment.slice(index, index + 2));
    }
    if (terms.length >= 24) break;
  }
  return [...new Set(terms)].slice(0, 24);
}

type RawKeywordResult = Omit<RetrievalResult, "similarity"> & { similarity: number | string };

export async function retrieveKeywordChunks(input: RetrievalQuery, options: { minSimilarity?: number } = {}): Promise<RetrievalResult[]> {
  if (input.knowledgeBaseId) await assertKnowledgeBaseAccess(input.userId, input.knowledgeBaseId);
  const terms = extractKeywordTerms(input.query);
  if (!terms.length) return [];
  const config = getEmbeddingConfig();
  const conditions = candidateConditions(input, config);
  const matches = terms.map((term) => {
    const pattern = `%${term}%`;
    return Prisma.sql`(chunk."text" ILIKE ${pattern} OR chunk."sectionPath" ILIKE ${pattern})`;
  });
  // PostgreSQL does not infer a prepared query parameter as text for this
  // extension function, so make the type explicit rather than allowing the
  // keyword channel to fail and silently degrade to vector-only retrieval.
  const scores = terms.map((term) => Prisma.sql`GREATEST(word_similarity(CAST(${term} AS text), chunk."text"), word_similarity(CAST(${term} AS text), COALESCE(chunk."sectionPath", '')))`);
  const score = Prisma.sql`GREATEST(${Prisma.join(scores)})`;
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 40);
  const rows = await prisma.$queryRaw<RawKeywordResult[]>(Prisma.sql`
    SELECT
      chunk."id" AS "chunkId", chunk."documentId" AS "documentId",
      document."knowledgeBaseId" AS "knowledgeBaseId", document."sourceIdentifier" AS "sourceIdentifier", chunk."ordinal" AS "ordinal",
      COALESCE(document."title", document."originalFilename") AS "documentTitle",
      document."category" AS "category", chunk."text" AS "text",
      chunk."sectionPath" AS "sectionPath", chunk."locator" AS "locator",
      chunk."pageFrom" AS "pageFrom", chunk."pageTo" AS "pageTo",
      ${score} AS "similarity"
    FROM "Embedding" embedding
    INNER JOIN "DocumentChunk" chunk ON chunk."id" = embedding."chunkId"
    INNER JOIN "DocumentChunkSet" chunk_set ON chunk_set."id" = chunk."chunkSetId"
    INNER JOIN "Document" document ON document."id" = chunk."documentId"
    INNER JOIN "KnowledgeBase" knowledge_base ON knowledge_base."id" = document."knowledgeBaseId"
    WHERE ${Prisma.join(conditions, " AND ")} AND (${Prisma.join(matches, " OR ")})
    ORDER BY ${score} DESC, chunk."id" ASC
    LIMIT ${limit}
  `);
  const minimum = options.minSimilarity ?? 0;
  return rows.map(toRetrievalResult).filter((row) => row.similarity >= minimum);
}
