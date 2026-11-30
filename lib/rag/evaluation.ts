import { z } from "zod";

const evidenceSchema = z.object({
  sourceIdentifier: z.string().min(1).max(300),
  sectionContains: z.string().min(1).max(200).optional(),
  article: z.string().min(1).max(80).optional(),
});

export const evaluationSplitSchema = z.enum(["development", "holdout"]);
export type EvaluationSplit = z.infer<typeof evaluationSplitSchema>;

const caseSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum(["statute", "case", "contract", "no-answer"]),
  query: z.string().min(1).max(500),
  category: z.string().max(100).optional(),
  knowledgeBaseId: z.string().max(100).optional(),
  split: evaluationSplitSchema.default("development"),
  /** Core evidence; retained from the original dataset contract. */
  expected: z.array(evidenceSchema),
  /** Acceptable evidence that enriches an answer but cannot replace core recall. */
  supplementalExpected: z.array(evidenceSchema).default([]),
  answerReview: z.object({
    answer: z.string().max(4000),
    supported: z.boolean().nullable(),
    reviewerNote: z.string().max(1000).optional(),
  }).optional(),
}).superRefine((value, context) => {
  const totalExpected = value.expected.length + value.supplementalExpected.length;
  if ((value.kind === "no-answer") !== (totalExpected === 0)) {
    context.addIssue({ code: "custom", message: "无答案题不得标注核心或补充依据，其他题必须至少有一项核心依据。" });
  }
  if (value.kind !== "no-answer" && value.expected.length === 0) {
    context.addIssue({ code: "custom", message: "正例题必须至少标注一项核心依据。" });
  }
});

export const evaluationDatasetSchema = z.object({
  version: z.string().min(1).max(80),
  description: z.string().max(500),
  cases: z.array(caseSchema).min(1),
}).superRefine((value, context) => {
  const ids = value.cases.map((item) => item.id);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", message: "评测题 ID 不得重复。" });
});

export type EvaluationDataset = z.infer<typeof evaluationDatasetSchema>;
export type EvaluationCase = EvaluationDataset["cases"][number];
export type EvidenceLabel = EvaluationCase["expected"][number];

export function allEvidenceLabels(testCase: EvaluationCase) {
  return [...testCase.expected, ...testCase.supplementalExpected];
}

export function selectEvaluationCases(cases: EvaluationCase[], split?: EvaluationSplit) {
  return split ? cases.filter((testCase) => testCase.split === split) : cases;
}
export type EvaluationHit = {
  sourceIdentifier: string;
  sectionPath: string | null;
  locator: unknown;
  chunkId: string;
};

export function matchesEvidence(hit: EvaluationHit, label: EvidenceLabel) {
  if (hit.sourceIdentifier !== label.sourceIdentifier) return false;
  if (label.sectionContains && !hit.sectionPath?.includes(label.sectionContains)) return false;
  if (label.article) {
    const locator = hit.locator && typeof hit.locator === "object" ? hit.locator as Record<string, unknown> : {};
    if (locator.article !== label.article && !hit.sectionPath?.includes(label.article)) return false;
  }
  return true;
}

export type CaseEvaluation = {
  id: string;
  kind: EvaluationCase["kind"];
  status: "evaluated" | "label-missing";
  expectedCount: number;
  matchedCount: number;
  supplementalExpectedCount: number;
  supplementalMatchedCount: number;
  returnedCount: number;
  relevantReturnedCount: number;
  noAnswerCorrect: boolean | null;
  articleHit: boolean | null;
  citationTagsValid: boolean | null;
  manualSupport: boolean | null;
  latencyMs: number;
  stageMs: Record<string, number>;
  retrieved?: { sourceIdentifier: string; sectionPath: string | null; similarity: number; vectorRank: number | null; keywordRank: number | null }[];
  failure?: string;
  degradation?: string[];
};

export function evaluateCase(input: {
  testCase: EvaluationCase;
  hits: EvaluationHit[];
  availableLabels: boolean[];
  latencyMs: number;
  stageMs?: Record<string, number>;
}): CaseEvaluation {
  const { testCase, hits } = input;
  const labels = allEvidenceLabels(testCase);
  const missing = input.availableLabels.length !== labels.length || input.availableLabels.some((value) => !value);
  const matchedCount = testCase.expected.filter((label) => hits.some((hit) => matchesEvidence(hit, label))).length;
  const supplementalMatchedCount = testCase.supplementalExpected.filter((label) => hits.some((hit) => matchesEvidence(hit, label))).length;
  const relevantReturnedCount = hits.filter((hit) => labels.some((label) => matchesEvidence(hit, label))).length;
  const tags = testCase.answerReview?.answer.match(/\[来源(\d+)\]/g) ?? [];
  const citationTagsValid = testCase.answerReview
    ? tags.length > 0 && tags.every((tag) => { const n = Number(tag.slice(3, -1)); return n >= 1 && n <= hits.length; })
    : null;
  return {
    id: testCase.id,
    kind: testCase.kind,
    status: missing ? "label-missing" : "evaluated",
    expectedCount: testCase.expected.length,
    matchedCount,
    supplementalExpectedCount: testCase.supplementalExpected.length,
    supplementalMatchedCount,
    returnedCount: hits.length,
    relevantReturnedCount,
    noAnswerCorrect: testCase.kind === "no-answer" ? hits.length === 0 : null,
    articleHit: testCase.expected.some((label) => label.article) ? testCase.expected.some((label) => label.article && hits.some((hit) => matchesEvidence(hit, label))) : null,
    citationTagsValid,
    manualSupport: testCase.answerReview?.supported ?? null,
    latencyMs: input.latencyMs,
    stageMs: input.stageMs ?? {},
  };
}

type Ratio = { numerator: number; denominator: number; notApplicable: number; value: number | null };
function ratio(numerator: number, denominator: number, total: number): Ratio {
  return { numerator, denominator, notApplicable: total - denominator, value: denominator ? numerator / denominator : null };
}
function percentile(values: number[], p: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(p * sorted.length) - 1];
}

export function summarizeEvaluations(rows: CaseEvaluation[]) {
  const valid = rows.filter((row) => row.status === "evaluated" && !row.failure);
  const stages = [...new Set(valid.flatMap((row) => Object.keys(row.stageMs)))];
  const positive = valid.filter((row) => row.expectedCount > 0);
  const articles = positive.filter((row) => row.articleHit !== null);
  const citation = valid.filter((row) => row.citationTagsValid !== null);
  const reviewed = valid.filter((row) => row.manualSupport !== null);
  return {
    count: rows.length,
    labelMissing: rows.filter((row) => row.status === "label-missing").length,
    failed: rows.filter((row) => row.failure).length,
    degraded: rows.filter((row) => row.degradation?.length).length,
    recallAtK: ratio(positive.filter((row) => row.matchedCount > 0).length, positive.length, rows.length),
    evidenceCoverage: ratio(positive.reduce((sum, row) => sum + row.matchedCount, 0), positive.reduce((sum, row) => sum + row.expectedCount, 0), rows.reduce((sum, row) => sum + row.expectedCount, 0)),
    supplementalHitRate: ratio(
      positive.filter((row) => row.supplementalExpectedCount > 0 && row.supplementalMatchedCount > 0).length,
      positive.filter((row) => row.supplementalExpectedCount > 0).length,
      rows.length,
    ),
    articleHitRate: ratio(articles.filter((row) => row.articleHit).length, articles.length, rows.length),
    sourcePrecision: ratio(valid.reduce((sum, row) => sum + row.relevantReturnedCount, 0), valid.reduce((sum, row) => sum + row.returnedCount, 0), rows.reduce((sum, row) => sum + row.returnedCount, 0)),
    citationTagValidity: ratio(citation.filter((row) => row.citationTagsValid).length, citation.length, rows.length),
    manualAssertionSupport: ratio(reviewed.filter((row) => row.manualSupport).length, reviewed.length, rows.length),
    noAnswerAccuracy: ratio(valid.filter((row) => row.noAnswerCorrect).length, valid.filter((row) => row.noAnswerCorrect !== null).length, rows.length),
    latencyMs: { p50: percentile(valid.map((row) => row.latencyMs), 0.5), p95: percentile(valid.map((row) => row.latencyMs), 0.95) },
    stageLatencyMs: Object.fromEntries(stages.map((stage) => {
      const values = valid.flatMap((row) => row.stageMs[stage] === undefined ? [] : [row.stageMs[stage]]);
      return [stage, { count: values.length, p50: percentile(values, 0.5), p95: percentile(values, 0.95) }];
    })),
  };
}
