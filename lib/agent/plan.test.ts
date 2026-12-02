import { describe, expect, it } from "vitest";
import { makeTaskPlan, parseTaskPlan } from "./plan";

describe("案件受控计划", () => {
  it("只接纳计划内材料和有序步骤", () => {
    const plan = makeTaskPlan("case-1", ["doc-1"], [{ ordinal: 0, toolName: "inspect-material", documentId: "doc-1", input: {} }]);
    expect(plan.limits.maxToolCalls).toBeGreaterThanOrEqual(plan.steps.length);
    expect(() => makeTaskPlan("case-1", ["doc-1"], [{ ordinal: 0, toolName: "inspect-material", documentId: "doc-2" }])).toThrow();
    expect(() => makeTaskPlan("case-1", ["doc-1"], [{ ordinal: 1, toolName: "inspect-material" }])).toThrow();
  });
  it("拒绝模型或客户端伪造权限和资源预算", () => {
    const plan = makeTaskPlan("case-1", ["doc-1"]);
    expect(() => parseTaskPlan({ ...plan, userId: "victim" })).toThrow();
    expect(() => parseTaskPlan({ ...plan, limits: { ...plan.limits, maxToolCalls: 999 } })).toThrow();
  });
});
