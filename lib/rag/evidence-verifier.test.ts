import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ completion: vi.fn() }));
vi.mock("@/lib/ai/client", () => ({ createStructuredJsonCompletion: mocks.completion }));

import { selectEvidenceVerifierCandidates, verifyEvidenceSupport } from "./evidence-verifier";

const config = { evidenceVerifierMaxCandidates: 3, evidenceVerifierMaxCandidateCharacters: 1600 };
const candidate = { documentTitle: "民法典", sectionPath: "第五百八十五条", text: "当事人可以约定一方违约时应当支付违约金。" };

describe("通用证据支持度核验", () => {
  it("从更宽的已授权候选窗口选择覆盖实质条件的精确条款", () => {
    const broad = { documentTitle: "民法典", sectionPath: "买卖合同", text: "出卖人应当按照约定履行义务。" };
    const precise = { documentTitle: "民法典", sectionPath: "第六百零六条", text: "出卖人应当按照约定交付与标的物有关的单证和资料。" };
    expect(selectEvidenceVerifierCandidates("出卖人应按约定交付哪些与标的物有关的单证和资料？", [broad, broad, broad, precise], 2)).toContain(precise);
  });

  it("接受覆盖所有问题条件的结构化支持结论", async () => {
    mocks.completion.mockResolvedValue(JSON.stringify({ decision: "supported", requiredAspects: ["违约金"], coveredAspects: ["违约金"], missingAspects: [], reason: "候选直接规定违约金。" }));
    await expect(verifyEvidenceSupport("违约金如何约定？", [candidate], config)).resolves.toMatchObject({ decision: "supported" });
  });

  it("将不完整证据和无效模型响应失败关闭", async () => {
    mocks.completion.mockResolvedValue(JSON.stringify({ decision: "insufficient-evidence", requiredAspects: ["药品注册"], coveredAspects: ["申请"], missingAspects: ["药品注册规则"], reason: "候选仅为一般申请程序。" }));
    await expect(verifyEvidenceSupport("药品注册需要什么材料？", [candidate], config)).resolves.toMatchObject({ decision: "insufficient-evidence" });
    mocks.completion.mockResolvedValue("not-json");
    await expect(verifyEvidenceSupport("药品注册需要什么材料？", [candidate], config)).resolves.toMatchObject({ decision: "indeterminate", reason: "invalid-model-response" });
  });

  it("将核验服务异常失败关闭", async () => {
    mocks.completion.mockRejectedValue(new Error("timeout"));
    await expect(verifyEvidenceSupport("药品注册需要什么材料？", [candidate], config)).resolves.toMatchObject({ decision: "indeterminate", reason: "verifier-unavailable" });
  });
});
