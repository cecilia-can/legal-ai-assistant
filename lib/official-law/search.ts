import "server-only";

import { getOfficialLawSearchConfig } from "@/lib/official-law/config";
import type { OfficialChatSource } from "@/types/chat";

const NPC_ORIGIN = "https://flk.npc.gov.cn";
const NPC_SEARCH_URL = `${NPC_ORIGIN}/law-search/search/list`;
const NPC_DETAIL_URL = `${NPC_ORIGIN}/law-search/search/flfgDetails`;

type OfficialLawSearchReason = "disabled" | "empty" | "timeout" | "upstream-error" | "invalid-result";
export type OfficialLawSearchResult = { sources: OfficialChatSource[]; reason: OfficialLawSearchReason | null; durationMs: number };
type NpcRow = { bbbs?: unknown; title?: unknown; zdjgName?: unknown; gbrq?: unknown; sxrq?: unknown; sxx?: unknown; flxz?: unknown };

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, maxLength) : null;
}

function asOptionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function effectiveness(value: unknown): string | null {
  return value === 3 || value === "3" ? "有效" : value === 2 || value === "2" ? "已修改" : value === 1 || value === "1" ? "已废止" : value === 4 || value === "4" ? "尚未生效" : null;
}

export function isAllowedOfficialLawUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "flk.npc.gov.cn" && url.pathname.startsWith("/law-search/");
  } catch { return false; }
}

function detailUrl(id: string): string { return `${NPC_DETAIL_URL}?bbbs=${encodeURIComponent(id)}`; }

function extractExcerpt(value: unknown, maxLength: number): string | null {
  const parts: string[] = [];
  const visit = (node: unknown) => {
    if (parts.join(" ").length >= maxLength) return;
    if (typeof node === "string") { const text = cleanText(node, maxLength); if (text) parts.push(text); return; }
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (typeof node === "object" && node !== null) {
      const record = node as Record<string, unknown>;
      for (const key of ["title", "content", "text", "children"]) visit(record[key]);
    }
  };
  visit(value);
  return cleanText(parts.join("\n"), maxLength);
}

function logSearch(result: OfficialLawSearchResult) {
  console.info(JSON.stringify({ event: "official_law_search", source: "npc-flk", resultCount: result.sources.length, durationMs: result.durationMs, reason: result.reason }));
}

export async function searchOfficialLaw(query: string, options?: { fetcher?: typeof fetch }): Promise<OfficialLawSearchResult> {
  const startedAt = Date.now();
  const config = getOfficialLawSearchConfig();
  const finish = (sources: OfficialChatSource[], reason: OfficialLawSearchReason | null) => {
    const result = { sources, reason, durationMs: Date.now() - startedAt }; logSearch(result); return result;
  };
  if (!config.enabled) return finish([], "disabled");
  const normalizedQuery = query.replace(/\s+/g, " ").trim().slice(0, config.maxQueryLength);
  const requestsLocalLaw = /(?:地方|本地|当地|本省|本市|自治区|特别行政区|[\u4e00-\u9fff]{2,4}(?:省|市))/.test(normalizedQuery);
  if (!normalizedQuery) return finish([], "empty");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  const fetcher = options?.fetcher ?? fetch;
  try {
    const response = await fetcher(NPC_SEARCH_URL, {
      method: "POST", headers: { "Content-Type": "application/json;charset=utf-8", Referer: `${NPC_ORIGIN}/`, "User-Agent": "legal-ai-assistant/0.1" },
      body: JSON.stringify({ searchRange: 1, sxrq: [], gbrq: [], searchType: 2, sxx: [], gbrqYear: [], flfgCodeId: [], zdjgCodeId: [], searchContent: normalizedQuery, orderByParam: { order: "-1", sort: "" }, pageNum: 1, pageSize: config.maxResults }), signal: controller.signal, cache: "no-store",
    });
    if (!response.ok) return finish([], "upstream-error");
    const payload = await response.json() as { rows?: unknown };
    if (!Array.isArray(payload.rows)) return finish([], "invalid-result");
    const sources: OfficialChatSource[] = [];
    for (const row of payload.rows as NpcRow[]) {
      const id = asOptionalText(row.bbbs); const title = cleanText(row.title, 500); const url = id ? `/api/official-law/download?bbbs=${encodeURIComponent(id)}` : null;
      if (!id || !title || !url) continue;
      if (row.flxz === "地方性法规" && !requestsLocalLaw) continue;
      let excerpt = title;
      try {
        const detailResponse = await fetcher(detailUrl(id), { headers: { Referer: `${NPC_ORIGIN}/`, "User-Agent": "legal-ai-assistant/0.1" }, signal: controller.signal, cache: "no-store" });
        if (!detailResponse.ok) continue;
        const detail = await detailResponse.json() as { data?: unknown };
        const record = detail.data as Record<string, unknown> | null;
        if (!record?.content) continue;
        excerpt = extractExcerpt(record.content, config.maxExcerptLength) ?? title;
      } catch (error) {
        if (controller.signal.aborted) throw error;
      }
      if (excerpt === title) continue;
      sources.push({ kind: "official", number: sources.length + 1, sourceId: `npc-flk:${id}`, documentTitle: title, issuingAuthority: asOptionalText(row.zdjgName), url, excerpt, publishedAt: asOptionalText(row.gbrq), effectiveAt: asOptionalText(row.sxrq), effectiveness: effectiveness(row.sxx) });
    }
    return finish(sources, sources.length ? null : "empty");
  } catch { return finish([], controller.signal.aborted ? "timeout" : "upstream-error"); }
  finally { clearTimeout(timer); }
}
