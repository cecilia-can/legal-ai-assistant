import { afterEach, describe, expect, it, vi } from "vitest";

import { isAllowedOfficialLawUrl, searchOfficialLaw } from "@/lib/official-law/search";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

const validRow = {
  bbbs: "law-1",
  title: "中华人民共和国劳动合同法",
  zdjgName: "全国人民代表大会常务委员会",
  gbrq: "2012-12-28",
  sxrq: "2013-07-01",
  sxx: 3,
  flxz: "法律",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("official law source guardrails", () => {
  it("仅认可国家法律法规数据库的 HTTPS 法律检索路径", () => {
    expect(isAllowedOfficialLawUrl("https://flk.npc.gov.cn/law-search/search/flfgDetails?bbbs=law-1")).toBe(true);
    expect(isAllowedOfficialLawUrl("http://flk.npc.gov.cn/law-search/search/flfgDetails?bbbs=law-1")).toBe(false);
    expect(isAllowedOfficialLawUrl("https://example.com/law-search/search/flfgDetails?bbbs=law-1")).toBe(false);
    expect(isAllowedOfficialLawUrl("https://flk.npc.gov.cn/untrusted-path")).toBe(false);
  });

  it("开关关闭时不触发网络请求", async () => {
    vi.stubEnv("OFFICIAL_LAW_SEARCH_ENABLED", "false");
    const fetcher = vi.fn();
    const result = await searchOfficialLaw("劳动合同法", { fetcher: fetcher as typeof fetch });
    expect(fetcher).not.toHaveBeenCalled();
    expect(result).toMatchObject({ sources: [], reason: "disabled" });
  });

  it("规范化正文齐全的官方结果，并避免日志包含用户问题全文", async () => {
    vi.stubEnv("OFFICIAL_LAW_SEARCH_ENABLED", "true");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ rows: [validRow] }))
      .mockResolvedValueOnce(jsonResponse({ data: { content: { title: "中华人民共和国劳动合同法", children: [{ title: "第十九条 试用期不得超过法定期限。" }] } } }));
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const result = await searchOfficialLaw("秘密问题：劳动合同法试用期", { fetcher: fetcher as typeof fetch });
    expect(result.reason).toBeNull();
    expect(result.sources).toEqual([expect.objectContaining({
      kind: "official", sourceId: "npc-flk:law-1", documentTitle: "中华人民共和国劳动合同法",
      effectiveness: "有效", url: "/api/official-law/download?bbbs=law-1",
    })]);
    expect(info).toHaveBeenCalledWith(expect.not.stringContaining("秘密问题"));
  });

  it("未明确地域时过滤地方性法规，且不请求其正文", async () => {
    vi.stubEnv("OFFICIAL_LAW_SEARCH_ENABLED", "true");
    const fetcher = vi.fn().mockResolvedValue(jsonResponse({ rows: [{ ...validRow, flxz: "地方性法规", title: "山西省劳动合同条例" }] }));
    const result = await searchOfficialLaw("劳动合同法试用期", { fetcher: fetcher as typeof fetch });
    expect(result).toMatchObject({ sources: [], reason: "empty" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("详情缺失时不把只有标题的结果作为依据", async () => {
    vi.stubEnv("OFFICIAL_LAW_SEARCH_ENABLED", "true");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ rows: [validRow] }))
      .mockResolvedValueOnce(jsonResponse({ data: { content: null } }));
    const result = await searchOfficialLaw("劳动合同法", { fetcher: fetcher as typeof fetch });
    expect(result).toMatchObject({ sources: [], reason: "empty" });
  });

  it("来源请求超时时返回明确原因码，不产生来源", async () => {
    vi.stubEnv("OFFICIAL_LAW_SEARCH_ENABLED", "true");
    vi.stubEnv("OFFICIAL_LAW_SEARCH_TIMEOUT_MS", "1");
    const fetcher = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const result = await searchOfficialLaw("劳动合同法", { fetcher: fetcher as typeof fetch });
    expect(result).toMatchObject({ sources: [], reason: "timeout" });
  });
});
