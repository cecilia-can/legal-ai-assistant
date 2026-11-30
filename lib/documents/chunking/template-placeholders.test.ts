import { describe, expect, it } from "vitest";

import { annotateContractTemplatePlaceholders } from "../ingestion/template-placeholders";
import type { NormalizedDocument } from "../ingestion/types";
import { createChunkCandidates, identifyStructure } from "./structure";

describe("合同模板占位字段切片", () => {
  it("单独的抽取省略号不生成切片或章节，条款仍记录未填写", () => {
    const lines = ["第十四条本合同解除的条件：…", "…", "…", "第十五条违约责任：…", "…", "…"];
    const normalized = annotateContractTemplatePlaceholders({ schemaVersion: "document-normalized-v2", sourceType: "pdf", extractionMethod: "native", metadata: {}, pages: [{ pageNumber: 2, text: lines.join("\n"), blocks: lines.map((text) => ({ kind: "heading" as const, text, sourcePage: 2 })) }] }, "合同");
    expect(normalized.pages[0].blocks[1].templateLayoutArtifact).toBe("blank_line");
    const { strategy, nodes } = identifyStructure(normalized, "合同");
    const chunks = createChunkCandidates(nodes, { artifactRoot: ".", maxChunkCharacters: 1_800, strategyVersion: "test" }, strategy);
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      "第十四条本合同解除的条件：[待填写]",
      "第十五条违约责任：[待填写]",
    ]);
    expect(chunks[1].locator.templatePlaceholders?.[0].label).toBe("违约责任");
  });
  it("将统一待填写文本和状态写入违约责任条款的 locator", () => {
    const source = "第十五条 违约责任：……";
    const normalized: NormalizedDocument = annotateContractTemplatePlaceholders({
      schemaVersion: "document-normalized-v2",
      sourceType: "txt",
      extractionMethod: "native",
      metadata: {},
      pages: [{ pageNumber: 2, text: source, blocks: [{ kind: "paragraph", text: source, sourcePage: 2 }] }],
    }, "合同");
    const { strategy, nodes } = identifyStructure(normalized, "合同");
    const chunks = createChunkCandidates(nodes, {
      artifactRoot: ".",
      maxChunkCharacters: 1_800,
      strategyVersion: "test",
    }, strategy);

    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toBe("第十五条 违约责任：[待填写]");
    expect(chunks[0].sectionPath).toContain("违约责任");
    expect(chunks[0].locator.templatePlaceholders).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "违约责任", kind: "ellipsis" }),
    ]));
  });

  it("合同中的孤立页码不生成可检索切片", () => {
    const normalized: NormalizedDocument = {
      schemaVersion: "document-normalized-v2", sourceType: "pdf", extractionMethod: "native", metadata: {},
      pages: [{ pageNumber: 1, text: "第一条 价款：[待填写]\n—1—", blocks: [
        { kind: "heading", text: "第一条 价款：[待填写]", sourcePage: 1 },
        { kind: "heading", text: "—1—", sourcePage: 1 },
      ] }],
    };
    const { strategy, nodes } = identifyStructure(normalized, "合同");
    const chunks = createChunkCandidates(nodes, { artifactRoot: ".", maxChunkCharacters: 1_800, strategyVersion: "test" }, strategy);
    expect(chunks.map((chunk) => chunk.text)).toEqual(["第一条 价款：[待填写]"]);
  });
});
