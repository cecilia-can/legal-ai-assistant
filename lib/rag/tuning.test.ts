import { describe, expect, it } from "vitest";
import { assertDevelopmentSplit, recommendTuning } from "./tuning";

const base = { config: {}, cases: [], summary: { recallAtK: { value: 0.8 }, noAnswerAccuracy: { value: 1 }, latencyMs: { p95: 80 } } };

describe("调参推荐", () => {
  it("优先选择无答案题更安全的配置，再比较召回率", () => {
    const result = recommendTuning([
      { ...base, id: "high-recall-unsafe", summary: { ...base.summary, recallAtK: { value: 0.95 }, noAnswerAccuracy: { value: 0.5 } } },
      { ...base, id: "safe" },
    ]);
    expect(result?.id).toBe("safe");
  });

  it("有召回下限时不以大幅误拒答换取拒答准确率", () => {
    const result = recommendTuning([
      { ...base, id: "unsafe-high-recall", summary: { ...base.summary, recallAtK: { value: 0.8 }, noAnswerAccuracy: { value: 0.4 } } },
      { ...base, id: "safe-but-overrejects", summary: { ...base.summary, recallAtK: { value: 0.4 }, noAnswerAccuracy: { value: 1 } } },
      { ...base, id: "balanced", summary: { ...base.summary, recallAtK: { value: 0.78 }, noAnswerAccuracy: { value: 0.6 } } },
    ], { minimumRecallAtK: 0.75 });
    expect(result?.id).toBe("balanced");
  });

  it("没有配置同时满足预验收线时不伪造推荐", () => {
    const result = recommendTuning([
      { ...base, id: "recall-only", summary: { ...base.summary, recallAtK: { value: 0.8 }, noAnswerAccuracy: { value: 0.6 } } },
      { ...base, id: "reject-only", summary: { ...base.summary, recallAtK: { value: 0.4 }, noAnswerAccuracy: { value: 1 } } },
    ], { minimumRecallAtK: 0.75, minimumNoAnswerAccuracy: 0.8 });
    expect(result).toBeNull();
  });

  it("拒绝将保留测试集用于选择参数", () => {
    expect(() => assertDevelopmentSplit("holdout")).toThrow("仅允许");
    expect(() => assertDevelopmentSplit(undefined)).toThrow("仅允许");
    expect(() => assertDevelopmentSplit("development")).not.toThrow();
  });
});
