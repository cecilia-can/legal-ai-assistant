import { describe, expect, it } from "vitest";

import { normalizeContractPdfTemplateLayout } from "./template-pdf-layout";
import type { NormalizedDocument } from "./types";

function documentWith(blocks: NormalizedDocument["pages"][number]["blocks"], layoutFeatures: NonNullable<NormalizedDocument["pages"][number]["layoutFeatures"]>): NormalizedDocument {
  return {
    schemaVersion: "document-normalized-v2",
    sourceType: "pdf",
    extractionMethod: "native",
    metadata: {},
    pages: [{ pageNumber: 1, text: blocks.map((block) => block.text).join("\n"), blocks, layoutFeatures }],
  };
}

describe("PDF 合同模板版式规范化", () => {
  it("只有与真实横线吻合的条款末尾省略号才会被改为填写线", () => {
    const normalized = normalizeContractPdfTemplateLayout(documentWith([
      { kind: "heading", text: "第十五条违约责任：…", bbox: [92, 495, 203, 506] },
      { kind: "paragraph", text: "本条依照……规定执行。", bbox: [92, 450, 240, 461] },
    ], [{ kind: "horizontal_line", bbox: [204, 500, 524, 500], source: "pdf_operator_list" }]), "合同");
    expect(normalized.pages[0].blocks[0]).toMatchObject({
      text: "第十五条违约责任：[待填写]",
      rawText: "第十五条违约责任：…",
      templatePlaceholders: [expect.objectContaining({ kind: "fill_line", label: "违约责任" })],
    });
    expect(normalized.pages[0].blocks[1]?.text).toBe("本条依照……规定执行。");
  });

  it("清除与横线重合的孤立文字层伪省略号，并记录空表格单元格", () => {
    const normalized = normalizeContractPdfTemplateLayout(documentWith([
      { kind: "paragraph", text: "…", bbox: [70, 747, 74, 758] },
      { kind: "paragraph", text: "价款", bbox: [10, 100, 45, 111] },
    ], [
      { kind: "horizontal_line", bbox: [70, 750, 524, 750], source: "pdf_operator_list" },
      { kind: "table_cell", bbox: [50, 90, 120, 120], source: "pdf_operator_list" },
    ]), "合同");
    expect(normalized.pages[0].blocks[0]).toMatchObject({ text: "[待填写]", rawText: "…", templateLayoutArtifact: "blank_line" });
    expect(normalized.pages[0].blocks[1]?.templatePlaceholders).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "empty_table_cell", sourceText: "" }),
    ]));
  });

  it("可在同一表单行清除多个经横线验证的内联伪省略号", () => {
    const normalized = normalizeContractPdfTemplateLayout(documentWith([
      { kind: "paragraph", text: "出卖人：…签订地点：…", bbox: [70, 600, 420, 611] },
    ], [
      { kind: "horizontal_line", bbox: [115, 605, 220, 605], source: "pdf_operator_list" },
      { kind: "horizontal_line", bbox: [320, 605, 524, 605], source: "pdf_operator_list" },
    ]), "合同");
    expect(normalized.pages[0].blocks[0]).toMatchObject({
      text: "出卖人：[待填写]签订地点：[待填写]",
      rawText: "出卖人：…签订地点：…",
    });
    expect(normalized.pages[0].blocks[0]?.templatePlaceholders).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "fill_line", label: "出卖人" }),
      expect.objectContaining({ kind: "fill_line", label: "签订地点" }),
    ]));
  });

  it("在已验证行尾填写线时，会清除行首的文字层伪省略号", () => {
    const normalized = normalizeContractPdfTemplateLayout(documentWith([
      { kind: "paragraph", text: "…合同编号：…", bbox: [92, 623, 427, 634] },
    ], [{ kind: "horizontal_line", bbox: [421, 620, 524, 620], source: "pdf_operator_list" }]), "合同");
    expect(normalized.pages[0].blocks[0]).toMatchObject({
      text: "合同编号：[待填写]",
      rawText: "…合同编号：…",
      templatePlaceholders: [expect.objectContaining({ kind: "fill_line", label: "合同编号" })],
    });
  });

  it("将文字层没有占位符的图形填写线插入到相邻文字之间", () => {
    const normalized = normalizeContractPdfTemplateLayout(documentWith([
      {
        kind: "paragraph", text: "甲方取得区地块", bbox: [10, 500, 180, 511],
        layoutTextRuns: [
          { text: "甲方取得", x: 10, y: 500, width: 45, height: 11 },
          { text: "区", x: 105, y: 500, width: 11, height: 11 },
          { text: "地块", x: 155, y: 500, width: 22, height: 11 },
        ],
      },
    ], [
      { kind: "horizontal_line", bbox: [57, 500, 100, 500], source: "pdf_operator_list" },
      { kind: "horizontal_line", bbox: [118, 500, 150, 500], source: "pdf_operator_list" },
    ]), "合同");
    expect(normalized.pages[0].blocks[0]).toMatchObject({
      text: "甲方取得[待填写]区[待填写]地块",
      rawText: "甲方取得区地块",
    });
  });
});
