import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
const mocks = vi.hoisted(() => ({ material: vi.fn() }));
vi.mock("./cases", () => ({ requireCaseMaterial: mocks.material }));
import { executeAgentTool, registerAgentTool } from "./tools";

const context = { userId: "owner", caseId: "case-1", materialIds: ["doc-1"] };
beforeEach(() => { mocks.material.mockReset(); mocks.material.mockResolvedValue({ id: "doc-1" }); });

describe("Agent 工具执行边界", () => {
  it("拒绝未知工具、无效参数和计划外材料", async () => {
    registerAgentTool({ name: "test-valid-tool", schema: z.object({ query: z.string().min(1) }).strict(), execute: async () => ({ status: "empty", summary: "无结果", sources: [] }) });
    await expect(executeAgentTool("unknown", {}, context)).rejects.toMatchObject({ status: 422 });
    await expect(executeAgentTool("test-valid-tool", { query: "" }, context)).rejects.toMatchObject({ status: 422 });
    await expect(executeAgentTool("test-valid-tool", { query: "x" }, context, "doc-2")).rejects.toMatchObject({ status: 403 });
  });
  it("保留结果来源并再次检查来源权限", async () => {
    registerAgentTool({ name: "test-source-tool", schema: z.object({}).strict(), execute: async () => ({ status: "completed", summary: "已找到", sources: [{ documentId: "doc-1", pageFrom: 2 }] }) });
    expect(await executeAgentTool("test-source-tool", {}, context, "doc-1")).toMatchObject({ status: "completed", sources: [{ pageFrom: 2 }] });
    expect(mocks.material).toHaveBeenCalledTimes(2);
    registerAgentTool({ name: "test-bad-source-tool", schema: z.object({}).strict(), execute: async () => ({ status: "completed", summary: "越权", sources: [{ documentId: "doc-2" }] }) });
    await expect(executeAgentTool("test-bad-source-tool", {}, context)).rejects.toMatchObject({ status: 403 });
  });
});
