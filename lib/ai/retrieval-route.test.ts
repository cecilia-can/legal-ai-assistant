import { describe, expect, it } from "vitest";
import { decideRetrievalRoute } from "@/lib/ai/retrieval-route";

describe("decideRetrievalRoute", () => {
  it("routes explicit private material to internal RAG", () => {
    expect(decideRetrievalRoute("根据我上传的合同模板检查违约金条款")).toBe("internal");
  });

  it("routes current-law requests to official search", () => {
    expect(decideRetrievalRoute("劳动合同法关于试用期的最新规定是什么？")).toBe("official");
  });

  it("uses both only for an explicit comparison", () => {
    expect(decideRetrievalRoute("把我的合同模板和劳动合同法最新规定对照一下")).toBe("both");
  });

  it("does not retrieve for ordinary conversation", () => {
    expect(decideRetrievalRoute("你好，请解释一下这个问题")).toBe("none");
  });
});
