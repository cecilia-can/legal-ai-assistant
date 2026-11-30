import { z } from "zod";
import { createStructuredJsonCompletion } from "@/lib/ai/client";
import type { RetrievalConfig } from "./config";

const modelAssessmentSchema = z.object({
  decision: z.enum(["supported", "insufficient-evidence"]),
  requiredAspects: z.array(z.string().trim().min(1).max(160)).min(1).max(8),
  coveredAspects: z.array(z.string().trim().min(1).max(160)).max(8),
  missingAspects: z.array(z.string().trim().min(1).max(160)).max(8),
  reason: z.string().trim().min(1).max(500),
}).superRefine((value, context) => {
  if (value.decision === "supported" && value.missingAspects.length) {
    context.addIssue({ code: "custom", message: "supported 不能包含未覆盖条件。" });
  }
  if (value.decision === "insufficient-evidence" && !value.missingAspects.length) {
    context.addIssue({ code: "custom", message: "资料不足必须说明未覆盖条件。" });
  }
});

export type EvidenceVerifierCandidate = {
  documentTitle: string;
  sectionPath: string | null;
  text: string;
};

export type EvidenceVerification =
  | { decision: "supported"; reason: string; requiredAspects: string[]; coveredAspects: string[]; missingAspects: [] }
  | { decision: "insufficient-evidence" | "indeterminate"; reason: string; requiredAspects: string[]; coveredAspects: string[]; missingAspects: string[] };

const genericPhrases = ["人民法院", "当事人", "合同", "义务", "责任", "约定", "应当", "可以", "是否", "如何", "哪些", "什么", "需要", "通常", "一般", "规定", "处理", "一方", "进行", "以及"];

function distinctiveQuery(query: string) {
  let normalized = query.normalize("NFKC").replace(/第[一二三四五六七八九十百千万零〇0-9]{1,12}条/g, "").replace(/\s+/g, "");
  for (const phrase of genericPhrases) normalized = normalized.replaceAll(phrase, "");
  return normalized.replace(/[^\p{Script=Han}a-zA-Z0-9]/gu, "");
}

function candidateCoverage(query: string, candidate: EvidenceVerifierCandidate) {
  const distinctive = distinctiveQuery(query);
  if (distinctive.length < 2) return { coverage: 0, spans: 0, longest: 0 };
  const source = `${candidate.documentTitle}${candidate.sectionPath ?? ""}${candidate.text}`.normalize("NFKC").replace(/\s+/g, "");
  let covered = 0;
  let spans = 0;
  let longest = 0;
  for (let index = 0; index < distinctive.length;) {
    let matchLength = 0;
    for (let end = distinctive.length; end >= index + 2; end--) {
      if (source.includes(distinctive.slice(index, end))) { matchLength = end - index; break; }
    }
    if (matchLength) { covered += matchLength; spans += 1; longest = Math.max(longest, matchLength); index += matchLength; }
    else index += 1;
  }
  return { coverage: covered / distinctive.length, spans, longest };
}

/** Select the most question-covering excerpts from an already authorized local window. */
export function selectEvidenceVerifierCandidates(query: string, candidates: EvidenceVerifierCandidate[], maximum: number) {
  const article = query.normalize("NFKC").match(/第[一二三四五六七八九十百千万零〇0-9]{1,12}条/)?.[0];
  return candidates.map((candidate, index) => {
    const signal = candidateCoverage(query, candidate);
    const source = `${candidate.sectionPath ?? ""}${candidate.text}`;
    const articleBonus = article && source.includes(article) ? 1 : 0;
    const score = articleBonus * 10 + signal.coverage * 3 + signal.longest / 100 + signal.spans / 1_000;
    return { candidate, index, score };
  }).sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, maximum)
    .map(({ candidate }) => candidate);
}

const SYSTEM_PROMPT = `你是法律 RAG 的证据充分性核验器，不提供法律建议，不补充外部知识。
任务：判断给定候选资料是否足以直接支持回答用户问题。
先从问题中抽取 1 至 8 个实质条件；再逐项核对候选资料。候选只出现“申请、许可、责任、材料、规定”等泛词，或只讨论相近但不同的法律领域、主体、程序或法律后果时，必须判定 insufficient-evidence。
只有至少一段候选资料直接覆盖所有实质条件时才可判定 supported。不得根据常识、训练知识或候选之外的信息补足。
仅输出 JSON：{"decision":"supported|insufficient-evidence","requiredAspects":[...],"coveredAspects":[...],"missingAspects":[...],"reason":"..."}。`;

function buildPrompt(query: string, candidates: EvidenceVerifierCandidate[], maxChars: number) {
  const evidence = candidates.map((candidate, index) => [
    `候选 ${index + 1}`,
    `标题：${candidate.documentTitle}`,
    `定位：${candidate.sectionPath ?? "未标注章节"}`,
    `正文：${candidate.text.slice(0, maxChars)}`,
  ].join("\n")).join("\n\n");
  return `用户问题：${query}\n\n候选资料：\n${evidence}`;
}

/**
 * A provider-agnostic, fail-closed evidence gate. It does not rerank or answer
 * a question; it only checks whether the already retrieved candidates support it.
 */
export async function verifyEvidenceSupport(
  query: string,
  candidates: EvidenceVerifierCandidate[],
  config: Pick<RetrievalConfig, "evidenceVerifierMaxCandidates" | "evidenceVerifierMaxCandidateCharacters">,
): Promise<EvidenceVerification> {
  const bounded = selectEvidenceVerifierCandidates(query, candidates, config.evidenceVerifierMaxCandidates);
  if (!bounded.length) return { decision: "insufficient-evidence", reason: "no-candidates", requiredAspects: [], coveredAspects: [], missingAspects: ["没有可核验的候选资料"] };
  let raw: string;
  try {
    raw = await createStructuredJsonCompletion([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildPrompt(query, bounded, config.evidenceVerifierMaxCandidateCharacters) },
    ]);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error && typeof error.status === "number" ? error.status : null;
    const reason = status === 429 ? "verifier-rate-limited" : status ? `verifier-service-${status}` : "verifier-unavailable";
    return { decision: "indeterminate", reason, requiredAspects: [], coveredAspects: [], missingAspects: ["核验服务不可用"] };
  }
  try {
    const parsed = modelAssessmentSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return { decision: "indeterminate", reason: "invalid-model-response", requiredAspects: [], coveredAspects: [], missingAspects: ["核验模型未返回有效结构化判断"] };
    const value = parsed.data;
    return value.decision === "supported"
      ? { decision: "supported", reason: value.reason, requiredAspects: value.requiredAspects, coveredAspects: value.coveredAspects, missingAspects: [] }
      : { decision: "insufficient-evidence", reason: value.reason, requiredAspects: value.requiredAspects, coveredAspects: value.coveredAspects, missingAspects: value.missingAspects };
  } catch {
    return { decision: "indeterminate", reason: "invalid-model-response", requiredAspects: [], coveredAspects: [], missingAspects: ["核验模型未返回有效结构化判断"] };
  }
}
