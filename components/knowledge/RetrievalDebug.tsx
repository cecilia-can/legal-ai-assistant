"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Search, Timer, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { KnowledgeBaseDto } from "@/lib/knowledge/contracts";
import type { RetrievalDebugCandidate, RetrievalDebugResponse } from "@/lib/rag/debug-contract";
import { Empty, KnowledgeShell, LoadState, Notice, inputClass, knowledgeFetch, panelClass, useKnowledge } from "./KnowledgeUi";

const modeLabel = { vector: "向量", hybrid: "混合", rerank: "混合 + 重排序" };
const score = (value: number | null) => value === null ? "—" : value.toFixed(3);

function CandidateCard({ candidate }: { candidate: RetrievalDebugCandidate }) {
  return <article className={panelClass}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><div className="flex flex-wrap items-center gap-2 text-xs text-muted"><span>{candidate.finalRank ? `最终第 ${candidate.finalRank} 名` : "未进入最终结果"}</span>{candidate.category && <span>· {candidate.category}</span>}</div><h3 className="mt-1 break-words font-semibold">{candidate.documentTitle}</h3><p className="mt-1 text-sm text-muted">{candidate.sectionPath ?? "未标注章节"}{candidate.pageFrom ? ` · 第 ${candidate.pageFrom}${candidate.pageTo && candidate.pageTo !== candidate.pageFrom ? `–${candidate.pageTo}` : ""} 页` : ""}</p></div>
      <Link href={`/knowledge-bases/${candidate.knowledgeBaseId}/documents/${candidate.documentId}`} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">查看文档 <ArrowUpRight size={14} /></Link>
    </div>
    <div className="mt-4 grid gap-2 rounded-xl bg-background p-3 text-xs text-muted sm:grid-cols-2 lg:grid-cols-4">
      <span>向量排名 {candidate.vectorRank ?? "—"} · {score(candidate.vectorSimilarity)}</span>
      <span>关键词排名 {candidate.keywordRank ?? "—"} · {score(candidate.keywordScore)}</span>
      <span>融合分 {score(candidate.fusionScore)}</span>
      <span>重排分 {score(candidate.rerankScore)}</span>
    </div>
    {candidate.excludedReason && <p className="mt-3 text-sm text-muted">未入选原因：{candidate.excludedReason}</p>}
    <p className="mt-4 whitespace-pre-wrap break-words border-t border-border pt-4 text-sm leading-7">{candidate.text}</p>
  </article>;
}

export function RetrievalDebug() {
  const { data: knowledgeBases, error: baseError, refresh } = useKnowledge<KnowledgeBaseDto[]>("/api/knowledge-bases");
  const [query, setQuery] = useState("");
  const [knowledgeBaseId, setKnowledgeBaseId] = useState("");
  const [category, setCategory] = useState("");
  const [limit, setLimit] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<RetrievalDebugResponse | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setResult(null);
    try {
      const data = await knowledgeFetch<RetrievalDebugResponse>("/api/retrieval-debug", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: query.trim(), ...(knowledgeBaseId ? { knowledgeBaseId } : {}), ...(category.trim() ? { category: category.trim() } : {}), limit }) });
      setResult(data);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "检索失败，请重试。"); }
    finally { setBusy(false); }
  }
  return <KnowledgeShell title="检索调试" description="检查当前服务端检索配置下的候选、来源与耗时。这里只展示你有权读取的知识库资料。">
    {!knowledgeBases ? <LoadState error={baseError} refresh={refresh} /> : <>
      <form onSubmit={submit} className={`${panelClass} space-y-5`}>
        <div><label htmlFor="debug-query" className="mb-2 block text-sm font-medium">法律问题或检索词</label><textarea id="debug-query" required minLength={2} maxLength={500} rows={3} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="例如：某条法规定义了什么条件？" className={`${inputClass} w-full resize-y`} /></div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><label htmlFor="debug-kb" className="mb-2 block text-sm font-medium">知识库</label><select id="debug-kb" value={knowledgeBaseId} onChange={(event) => setKnowledgeBaseId(event.target.value)} className={`${inputClass} w-full`}><option value="">全部可访问知识库</option>{knowledgeBases.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
          <div><label htmlFor="debug-category" className="mb-2 block text-sm font-medium">分类</label><input id="debug-category" maxLength={100} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="可选，如法规" className={`${inputClass} w-full`} /></div>
          <div><label htmlFor="debug-limit" className="mb-2 block text-sm font-medium">最终结果数</label><input id="debug-limit" type="number" min={1} max={20} step={1} value={limit} onChange={(event) => setLimit(Number(event.target.value))} className={`${inputClass} w-full`} /></div>
        </div>
        <Button type="submit" disabled={busy || query.trim().length < 2 || !Number.isInteger(limit) || limit < 1 || limit > 20}><Search size={16} className="mr-2" />{busy ? "检索中…" : "开始检索"}</Button>
      </form>
      {error && <div className="mt-5"><Notice error>{error}</Notice></div>}
      {result && <section className="mt-8 space-y-5" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">检索结果</h2><p className="mt-1 text-sm text-muted">{modeLabel[result.mode]} · 向量 {result.vectorCount} 条 · 关键词 {result.keywordCount} 条 · 最终 {result.results.length} 条</p></div><div className="flex flex-wrap items-center gap-2 text-xs text-muted"><Timer size={14} />{Object.entries(result.stageMs).map(([stage, ms]) => <span key={stage} className="rounded-md bg-surface px-2 py-1">{stage} {ms} ms</span>)}</div></div>
        <Notice error={result.confidence.decision === "insufficient-evidence"}>证据判定：{result.confidence.decision === "accepted" ? "可回答" : "资料不足，聊天将拒答"}（{result.confidence.reason}）· 最高词面覆盖 {score(result.confidence.strongestLexicalCoverage)} · 特征覆盖 {score(result.confidence.strongestDistinctiveCoverage)} / {result.confidence.strongestDistinctiveSpanCount ?? "—"} 段 · 专题锚点覆盖 {score(result.confidence.strongestTopicAnchorCoverage)}</Notice>
        {result.degradation.map((item) => <Notice key={item} error>{item}</Notice>)}
        {!result.results.length ? <Empty title="未找到符合条件的资料" text="可调整问题、分类或知识库后重试。" /> : <div className="space-y-4">{result.results.map((candidate) => <CandidateCard key={candidate.chunkId} candidate={candidate} />)}</div>}
        {result.candidates.length > result.results.length && <details className={panelClass}><summary className="cursor-pointer font-medium">查看未入选候选（{result.candidates.length - result.results.length}）</summary><div className="mt-4 space-y-4">{result.candidates.filter((candidate) => candidate.finalRank === null).map((candidate) => <CandidateCard key={candidate.chunkId} candidate={candidate} />)}</div></details>}
      </section>}
    </>}
  </KnowledgeShell>;
}
