import { describe, expect, it } from "vitest";
import { clarificationMessage, routeFromIntent, type ChatIntent } from "@/lib/ai/intent";

describe("intent route mapping", () => {
  it("routes a confirmed document comparison to both trusted sources", () => {
    const intent: ChatIntent = {
      task: "document_comparison", sources: ["knowledge_base", "official_law"],
      needsClarification: false, missing: [], question: "",
    };
    expect(routeFromIntent(intent)).toBe("both");
  });

  it("keeps a concise clarification message", () => {
    const intent: ChatIntent = {
      task: "document_comparison", sources: ["knowledge_base", "official_law"],
      needsClarification: true, missing: ["target_document"], question: "请提供知识库文档名称。",
    };
    expect(clarificationMessage(intent)).toBe("请提供知识库文档名称。");
  });
});
