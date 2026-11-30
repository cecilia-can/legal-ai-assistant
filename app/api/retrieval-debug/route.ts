import { z } from "zod";
import { knowledgeApi, objectBody } from "@/lib/knowledge/api";
import { KnowledgeError } from "@/lib/knowledge/contracts";
import { KnowledgeBaseAccessError } from "@/lib/rag/access";
import type { RetrievalDebugCandidate, RetrievalDebugResponse } from "@/lib/rag/debug-contract";
import { retrieveWithDiagnostics } from "@/lib/rag/retrieval";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const inputSchema = z.object({
  query: z.string().trim().min(2).max(500),
  knowledgeBaseId: z.string().min(1).max(100).optional(),
  category: z.string().trim().min(1).max(100).optional(),
  limit: z.number().int().min(1).max(20).optional(),
}).strict();

export function POST(request: Request) {
  return knowledgeApi(request, async (userId): Promise<RetrievalDebugResponse> => {
    const parsed = inputSchema.safeParse(await objectBody(request));
    if (!parsed.success) throw new KnowledgeError("检索问题或筛选参数无效。", 400);
    try {
      const { results, diagnostics } = await retrieveWithDiagnostics({ userId, ...parsed.data });
      const ranks = new Map(results.map((result, index) => [result.chunkId, index + 1]));
      const candidates: RetrievalDebugCandidate[] = diagnostics.candidates.map((candidate) => ({
        chunkId: candidate.chunkId,
        documentId: candidate.documentId,
        knowledgeBaseId: candidate.knowledgeBaseId,
        documentTitle: candidate.documentTitle,
        category: candidate.category,
        sectionPath: candidate.sectionPath,
        pageFrom: candidate.pageFrom,
        pageTo: candidate.pageTo,
        text: candidate.text.slice(0, 1200),
        vectorRank: candidate.vectorRank,
        keywordRank: candidate.keywordRank,
        vectorSimilarity: candidate.vectorSimilarity,
        keywordScore: candidate.keywordScore,
        fusionScore: candidate.fusionScore,
        rerankScore: candidate.rerankScore,
        finalRank: ranks.get(candidate.chunkId) ?? null,
        excludedReason: candidate.excludedReason,
      }));
      return { mode: diagnostics.mode, stageMs: diagnostics.stageMs, degradation: diagnostics.degradation, vectorCount: diagnostics.vectorCount, keywordCount: diagnostics.keywordCount, confidence: diagnostics.confidence, results: candidates.filter((item) => item.finalRank !== null).sort((a, b) => (a.finalRank ?? 0) - (b.finalRank ?? 0)), candidates };
    } catch (error) {
      if (error instanceof KnowledgeBaseAccessError) throw new KnowledgeError("知识库不存在或无权访问。", 404);
      throw error;
    }
  });
}
