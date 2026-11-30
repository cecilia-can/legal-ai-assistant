import { describe, expect, it } from "vitest";
import { evaluateCase, evaluationDatasetSchema, selectEvaluationCases, summarizeEvaluations } from "./evaluation";

const statute = evaluationDatasetSchema.parse({ version: "test", description: "", cases: [{ id: "one", kind: "statute", query: "第十二条", expected: [{ sourceIdentifier: "law:v1", sectionContains: "第十二条", article: "第十二条" }], answerReview: { answer: "结论。[来源1]", supported: false } }] }).cases[0];
const hit = { chunkId: "chunk-1", sourceIdentifier: "law:v1", sectionPath: "第一章 / 第十二条", locator: { article: "第十二条" } };

describe("法律检索评测口径", () => {
  it("区分标签有效、引用标签有效与人工断言支持", () => {
    const row = evaluateCase({ testCase: statute, hits: [hit], availableLabels: [true], latencyMs: 12 });
    expect(row.matchedCount).toBe(1);
    expect(row.citationTagsValid).toBe(true);
    expect(row.manualSupport).toBe(false);
    const report = summarizeEvaluations([row]);
    expect(report.recallAtK).toMatchObject({ numerator: 1, denominator: 1 });
    expect(report.citationTagValidity).toMatchObject({ numerator: 1, denominator: 1 });
    expect(report.manualAssertionSupport).toMatchObject({ numerator: 0, denominator: 1 });
    expect(summarizeEvaluations([{ ...row, degradation: ["向量检索不可用"] }]).degraded).toBe(1);
    expect(summarizeEvaluations([{ ...row, stageMs: { vector: 10, keyword: 2 } }]).stageLatencyMs).toMatchObject({ vector: { p50: 10, p95: 10 }, keyword: { p50: 2, p95: 2 } });
  });

  it("标签失效不混入召回分母", () => {
    const row = evaluateCase({ testCase: statute, hits: [], availableLabels: [false], latencyMs: 3 });
    expect(row.status).toBe("label-missing");
    expect(summarizeEvaluations([row]).recallAtK).toMatchObject({ denominator: 0, notApplicable: 1 });
  });

  it("无答案题单列正确拒答", () => {
    const noAnswer = evaluationDatasetSchema.parse({ version: "test", description: "", cases: [{ id: "none", kind: "no-answer", query: "无答案", expected: [] }] }).cases[0];
    expect(evaluateCase({ testCase: noAnswer, hits: [], availableLabels: [], latencyMs: 1 }).noAnswerCorrect).toBe(true);
    expect(evaluateCase({ testCase: noAnswer, hits: [hit], availableLabels: [], latencyMs: 1 }).noAnswerCorrect).toBe(false);
  });

  it("补充依据计入来源准确率，但不改变核心召回口径", () => {
    const testCase = evaluationDatasetSchema.parse({ version: "test", description: "", cases: [{
      id: "core-and-supplemental", kind: "statute", query: "违约金调整",
      expected: [{ sourceIdentifier: "law:v1", sectionContains: "第十二条" }],
      supplementalExpected: [{ sourceIdentifier: "law:v1", sectionContains: "第十三条" }],
    }] }).cases[0];
    const supplementalHit = { ...hit, sectionPath: "第一章 / 第十三条", locator: { article: "第十三条" } };
    const row = evaluateCase({ testCase, hits: [supplementalHit], availableLabels: [true, true], latencyMs: 6 });
    expect(row.matchedCount).toBe(0);
    expect(row.supplementalMatchedCount).toBe(1);
    expect(row.relevantReturnedCount).toBe(1);
    expect(summarizeEvaluations([row])).toMatchObject({
      recallAtK: { numerator: 0, denominator: 1 },
      supplementalHitRate: { numerator: 1, denominator: 1 },
      sourcePrecision: { numerator: 1, denominator: 1 },
    });
  });

  it("拒答题不能含有任何补充依据", () => {
    expect(() => evaluationDatasetSchema.parse({ version: "test", description: "", cases: [{
      id: "invalid", kind: "no-answer", query: "无答案", expected: [], supplementalExpected: [{ sourceIdentifier: "law:v1" }],
    }] })).toThrow();
  });

  it("默认开发集，并可单独选择保留测试集", () => {
    const dataset = evaluationDatasetSchema.parse({ version: "test", description: "", cases: [
      { id: "development", kind: "statute", query: "法规", expected: [{ sourceIdentifier: "law:v1" }] },
      { id: "holdout", kind: "contract", query: "合同", split: "holdout", expected: [{ sourceIdentifier: "contract:v1" }] },
    ] });
    expect(dataset.cases[0].split).toBe("development");
    expect(selectEvaluationCases(dataset.cases, "development").map((item) => item.id)).toEqual(["development"]);
    expect(selectEvaluationCases(dataset.cases, "holdout").map((item) => item.id)).toEqual(["holdout"]);
  });
});
