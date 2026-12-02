import { knowledgeApi, objectBody } from "@/lib/knowledge/api";
import { createCase } from "@/lib/agent/cases";

export const runtime = "nodejs";
export function POST(request: Request) {
  return knowledgeApi(request, async (userId) => createCase(userId, await objectBody(request, 24_000)), 201);
}
