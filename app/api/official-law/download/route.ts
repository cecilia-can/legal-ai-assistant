import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const NPC_ORIGIN = "https://flk.npc.gov.cn";

function isOfficialObjectStorageUrl(url: URL): boolean {
  return url.protocol === "https:" && (
    url.hostname === "flkoss.obs-bj2.cucloud.cn" ||
    url.hostname === "flkoss.obs.cn-north-4.myhuaweicloud.com"
  );
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const bbbs = requestUrl.searchParams.get("bbbs")?.trim() ?? "";
  const preview = requestUrl.searchParams.get("mode") === "preview";
  if (!/^[a-f0-9]{16,64}$/i.test(bbbs)) return NextResponse.json({ message: "无效的法规标识。" }, { status: 400 });
  try {
    const response = await fetch(`${NPC_ORIGIN}/law-search/download/pc?format=pdf&bbbs=${encodeURIComponent(bbbs)}&fileId=`, { headers: { Referer: `${NPC_ORIGIN}/`, "User-Agent": "legal-ai-assistant/0.1" }, cache: "no-store" });
    const payload = await response.json() as { data?: { url?: unknown } };
    const url = payload.data?.url;
    if (typeof url !== "string") throw new Error("missing url");
    const parsed = new URL(url);
    if (!isOfficialObjectStorageUrl(parsed)) throw new Error(`untrusted object-storage host: ${parsed.hostname}`);
    if (!preview) return NextResponse.redirect(parsed);

    const pdf = await fetch(parsed, { headers: { Referer: `${NPC_ORIGIN}/`, "User-Agent": "legal-ai-assistant/0.1" }, cache: "no-store" });
    if (!pdf.ok || !pdf.body) throw new Error(`official pdf unavailable: ${pdf.status}`);
    return new Response(pdf.body, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        ...(pdf.headers.get("content-length") ? { "Content-Length": pdf.headers.get("content-length")! } : {}),
      },
    });
  } catch (error) {
    console.error("official PDF preview failed", error);
    return NextResponse.json({ message: "暂时无法获取官方原件，请稍后重试。" }, { status: 502 });
  }
}
