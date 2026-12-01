import { describe, expect, it } from "vitest";
import { buildRagContext } from "./context";
import type { RetrievalResult } from "./retrieval";

const result: RetrievalResult = {
  chunkId: "chunk-1", knowledgeBaseId: "kb-1", documentId: "doc-1", sourceIdentifier: "source-1", ordinal: 1,
  documentTitle: "劳动合同法", category: "法规", text: "第九条 不得扣押证件。",
  sectionPath: "第九条", locator: {}, pageFrom: 1, pageTo: 1, similarity: 0.8,
};

describe("RAG 来源快照", () => {
  it("编号与实际送入上下文的文本一一对应，跳过空切片", () => {
    const context = buildRagContext([{ ...result, text: " " }, result, { ...result, chunkId: "chunk-2", text: "第八十四条 责令退还。" }]);
    expect(context?.sources.map((source) => source.number)).toEqual([1, 2]);
    const internalSources = context?.sources.filter((source) => source.kind !== "official") ?? [];
    expect(internalSources.map((source) => source.text)).toEqual([result.text, "第八十四条 责令退还。"]);
    expect(context?.content).toContain("[来源1] 劳动合同法");
    expect(context?.content).toContain("[来源2] 劳动合同法");
    expect(context?.sourceCount).toBe(2);
  });

  it("向模型明确标识未填写的模板字段，但不改写原始证据", () => {
    const text = "第十五条 违约责任：……";
    const context = buildRagContext([{
      ...result,
      text,
      sectionPath: "第十五条 违约责任",
      templatePlaceholders: [{ kind: "ellipsis", label: "违约责任", sourceText: "……", derived: true }],
    }]);
    expect(context?.content).toContain("模板状态：以下字段未填写：违约责任");
    expect(context?.content).toContain("不得据此推断具体金额、比例、日期或责任内容");
    const source = context?.sources[0];
    expect(source?.kind === "official" ? undefined : source?.text).toBe(text);
  });
});
