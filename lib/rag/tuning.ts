import type { CaseEvaluation } from "./evaluation";

export type TuningSummary = {
  recallAtK: { value: number | null };
  noAnswerAccuracy: { value: number | null };
  latencyMs: { p95: number | null };
};

export type TuningReportRow<T> = {
  id: string;
  config: T;
  summary: TuningSummary;
  cases: CaseEvaluation[];
};

/** Guardrail: parameter choice must never use the independent holdout split. */
export function assertDevelopmentSplit(split: string | undefined) {
  if (split !== "development") throw new Error("自动调参仅允许 --split development；保留测试集不得用于选择参数。");
}

/** Prefer safe no-answer behavior first, then core recall. */
export function recommendTuning<T>(reports: TuningReportRow<T>[], options: { minimumRecallAtK?: number; minimumNoAnswerAccuracy?: number } = {}) {
  const hasConstraints = options.minimumRecallAtK !== undefined || options.minimumNoAnswerAccuracy !== undefined;
  const eligible = reports.filter((report) =>
    (options.minimumRecallAtK === undefined || (report.summary.recallAtK.value ?? -1) >= options.minimumRecallAtK) &&
    (options.minimumNoAnswerAccuracy === undefined || (report.summary.noAnswerAccuracy.value ?? -1) >= options.minimumNoAnswerAccuracy),
  );
  if (hasConstraints && !eligible.length) return null;
  return [...(eligible.length ? eligible : reports)].sort((left, right) => {
    const noAnswer = (right.summary.noAnswerAccuracy.value ?? -1) - (left.summary.noAnswerAccuracy.value ?? -1);
    if (noAnswer) return noAnswer;
    const recall = (right.summary.recallAtK.value ?? -1) - (left.summary.recallAtK.value ?? -1);
    if (recall) return recall;
    const latency = (left.summary.latencyMs.p95 ?? Number.POSITIVE_INFINITY) - (right.summary.latencyMs.p95 ?? Number.POSITIVE_INFINITY);
    if (latency) return latency;
    return left.id.localeCompare(right.id);
  })[0] ?? null;
}
