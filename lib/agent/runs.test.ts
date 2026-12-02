import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  requireCase: vi.fn(), material: vi.fn(), runFind: vi.fn(), runFindFirst: vi.fn(), runCreate: vi.fn(), runUpdate: vi.fn(), runUpdateMany: vi.fn(), stepUpdateMany: vi.fn(), execute: vi.fn(), register: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: { agentRun: { findUnique: mocks.runFind, findFirst: mocks.runFindFirst, create: mocks.runCreate, update: mocks.runUpdate, updateMany: mocks.runUpdateMany }, agentStep: { updateMany: mocks.stepUpdateMany } } }));
vi.mock("./cases", () => ({ requireCase: mocks.requireCase, requireCaseMaterial: mocks.material }));
vi.mock("./tools", () => ({ registerAgentTool: mocks.register, executeAgentTool: mocks.execute, inputDigest: () => "digest" }));
import { advanceAgentRun, cancelAgentRun, createAgentRun, resumeAgentRun } from "./runs";
import { makeTaskPlan } from "./plan";

function fixture(status = "pending") {
  const plan = makeTaskPlan("c1", ["d1"], [{ ordinal: 0, toolName: "inspect-material", documentId: "d1", input: {} }]);
  return { id: "r1", caseId: "c1", userId: "owner", requestKey: "key", status, plan,
    maxSteps: 8, maxToolCalls: 8, maxDurationMs: 120_000, maxModelTokens: 12_000, usedToolCalls: 0, usedModelTokens: 0,
    createdAt: new Date(), startedAt: null, steps: [{ id: "s1", ordinal: 0, toolName: "inspect-material", inputDigest: "digest", status: "pending", attempts: 0, leaseExpiresAt: null }] };
}

beforeEach(() => {
  vi.clearAllMocks(); mocks.requireCase.mockResolvedValue({ id: "c1" }); mocks.material.mockResolvedValue({ id: "d1" });
  mocks.runFindFirst.mockResolvedValue(fixture()); mocks.runFind.mockResolvedValue(null); mocks.runUpdateMany.mockResolvedValue({ count: 1 }); mocks.stepUpdateMany.mockResolvedValue({ count: 1 });
  mocks.execute.mockResolvedValue({ status: "completed", summary: "已确认", sources: [{ documentId: "d1" }] });
});

describe("Agent 运行边界", () => {
  it("服务端按已授权材料生成计划，拒绝重复与越界材料", async () => {
    mocks.runCreate.mockResolvedValue({ id: "r1" });
    expect((await createAgentRun("owner", "c1", "key", ["d1"]))?.id).toBe("r1");
    expect(mocks.material).toHaveBeenCalledWith("owner", "c1", "d1");
    await expect(createAgentRun("owner", "c1", "other", ["d1", "d1"])).rejects.toThrow();
  });
  it("完成的步骤不会重新执行，运行可结束", async () => {
    mocks.runFindFirst.mockResolvedValue({ ...fixture(), steps: [{ ...fixture().steps[0], status: "completed" }] });
    await advanceAgentRun("owner", "c1", "r1");
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.runUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "completed" }) }));
  });
  it("调用上限前停止且不执行工具", async () => {
    mocks.runFindFirst.mockResolvedValue({ ...fixture(), usedToolCalls: 8 });
    await advanceAgentRun("owner", "c1", "r1");
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.runUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "limited", failureCode: "TOOL_LIMIT" }) }));
  });
  it("领取步骤后记录工具来源和消耗", async () => {
    await advanceAgentRun("owner", "c1", "r1");
    expect(mocks.execute).toHaveBeenCalledWith("inspect-material", {}, { userId: "owner", caseId: "c1", materialIds: ["d1"] }, "d1");
    expect(mocks.stepUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "completed", sourceRefs: [{ documentId: "d1" }] }) }));
    expect(mocks.runUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ usedToolCalls: { increment: 1 } }) }));
  });
  it("工具需要用户输入时进入等待状态", async () => {
    mocks.execute.mockResolvedValue({ status: "failed", summary: "缺少信息", sources: [], failureCode: "NEED_INPUT" });
    await advanceAgentRun("owner", "c1", "r1");
    expect(mocks.runUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "waiting_input" }) }));
  });
  it("恢复等待输入的运行并允许过期租约重试", async () => {
    mocks.runFindFirst.mockResolvedValueOnce(fixture("waiting_input"));
    await resumeAgentRun("owner", "c1", "r1");
    expect(mocks.runUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "pending" }) }));
    mocks.runFindFirst.mockResolvedValue({ ...fixture("running"), steps: [{ ...fixture().steps[0], status: "running", leaseExpiresAt: new Date(Date.now() - 1000) }] });
    await advanceAgentRun("owner", "c1", "r1");
    expect(mocks.stepUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ OR: expect.any(Array) }) }));
  });
  it("模型预算耗尽与重试次数耗尽时安全停止", async () => {
    mocks.runFindFirst.mockResolvedValueOnce({ ...fixture(), usedModelTokens: 12_000 });
    await advanceAgentRun("owner", "c1", "r1");
    expect(mocks.runUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "limited", failureCode: "MODEL_BUDGET" }) }));
    mocks.runFindFirst.mockResolvedValue({ ...fixture(), steps: [{ ...fixture().steps[0], status: "failed", attempts: 2 }] });
    await advanceAgentRun("owner", "c1", "r1");
    expect(mocks.runUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "failed", failureCode: "RETRY_LIMIT" }) }));
  });
  it("取消后不执行剩余步骤", async () => {
    mocks.runFindFirst.mockResolvedValue(fixture("cancelled"));
    await advanceAgentRun("owner", "c1", "r1");
    expect(mocks.execute).not.toHaveBeenCalled();
    await cancelAgentRun("owner", "c1", "r1");
    expect(mocks.runUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "cancelled" }) }));
  });
});
