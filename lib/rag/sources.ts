import type { ChatSource, InternalChatSource, OfficialChatSource } from "@/types/chat";

/** Only server-produced, bounded source snapshots are exposed with chat messages. */
export function parseChatSources(value: unknown): ChatSource[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const sources: ChatSource[] = [];
  for (const item of value.slice(0, 20)) {
    if (!item || typeof item !== "object") continue;
    const source = item as Record<string, unknown>;
    if (!Number.isInteger(source.number) || (source.number as number) < 1 || (source.number as number) > 20 || seen.has(source.number as number)) continue;
    if (source.kind === "official") {
      if (
        typeof source.sourceId !== "string" ||
        typeof source.documentTitle !== "string" ||
        typeof source.url !== "string" ||
        typeof source.excerpt !== "string" ||
        source.documentTitle.length > 500 ||
        source.excerpt.length > 12_000 ||
        !isOptionalText(source.issuingAuthority) ||
        !isOptionalText(source.publishedAt) ||
        !isOptionalText(source.effectiveAt) ||
        !isOptionalText(source.effectiveness)
      ) continue;
      seen.add(source.number as number);
      sources.push(source as OfficialChatSource);
      continue;
    }
    if (typeof source.chunkId !== "string" || typeof source.knowledgeBaseId !== "string" || typeof source.documentId !== "string" || typeof source.documentTitle !== "string" || typeof source.text !== "string") continue;
    if (source.text.length > 12_000 || source.documentTitle.length > 500) continue;
    if (!isOptionalText(source.sectionPath) || !isOptionalPage(source.pageFrom) || !isOptionalPage(source.pageTo)) continue;
    seen.add(source.number as number);
    sources.push(source as InternalChatSource);
  }
  return sources;
}

function isOptionalText(field: unknown): field is string | null {
  return field === null || typeof field === "string";
}

function isOptionalPage(field: unknown): field is number | null {
  return field === null || (Number.isInteger(field) && (field as number) > 0);
}
