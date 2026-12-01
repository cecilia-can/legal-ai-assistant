import { describe, expect, it } from "vitest";

import { annotateContractTemplatePlaceholders } from "./template-placeholders";
import type { NormalizedDocument } from "./types";

function documentWith(text: string, kind: "paragraph" | "table" = "paragraph"): NormalizedDocument {
  return {
    schemaVersion: "document-normalized-v2",
    sourceType: "txt",
    extractionMethod: "native",
    metadata: {},
    pages: [{ pageNumber: 1, text, blocks: [{ kind, text, locator: "line:1" }] }],
  };
}

describe("合同模板占位字段规范化", () => {
  it("将条款末尾的模板省略号统一显示为待填写，并保留原文", () => {
    const source = "第十五条 违约责任：……";
    const normalized = annotateContractTemplatePlaceholders(documentWith(source), "合同");
    const block = normalized.pages[0].blocks[0];
    expect(block.text).toBe("第十五条 违约责任：[待填写]");
    expect(block.rawText).toBe(source);
    expect(block.templatePlaceholders).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "ellipsis", label: "违约责任", sourceText: "……", derived: true }),
    ]));
  });

  it("将连续下划线统一显示为待填写并保留列位置", () => {
    const underlined = annotateContractTemplatePlaceholders(documentWith("违约金：________"), "合同");
    expect(underlined.pages[0].blocks[0]).toMatchObject({ text: "违约金：[待填写]", rawText: "违约金：________" });
    expect(underlined.pages[0].blocks[0].templatePlaceholders).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "underline", label: "违约金" }),
    ]));

    const table = annotateContractTemplatePlaceholders(documentWith("项目 | 金额\n违约金 |", "table"), "合同");
    expect(table.pages[0].blocks[0].templatePlaceholders).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "empty_table_cell", label: "金额", sourceText: "" }),
    ]));
  });

  it("不把普通正文中的省略号当作待填写字段", () => {
    const normalized = annotateContractTemplatePlaceholders(documentWith("本条依照……规定执行。"), "合同");
    expect(normalized.pages[0].blocks[0].templatePlaceholders).toBeUndefined();
  });

  it("识别旧版 Word 提取为普通空格的劳动合同字段", () => {
    const source = "第二条 乙方工作岗位是 ，岗位职责为 。乙方的工作地点为 。\n第三条 执行以下第 种工时制度。\n第六条 工资为 元，于每月 日前支付。";
    const normalized = annotateContractTemplatePlaceholders(documentWith(source), "合同");
    const block = normalized.pages[0].blocks[0];

    expect(block.rawText).toBe(source);
    expect(block.text).toBe("第二条 乙方工作岗位是[待填写]，岗位职责为[待填写]。乙方的工作地点为[待填写]。\n第三条 执行以下第[待填写]种工时制度。\n第六条 工资为[待填写]元，于每月[待填写]日前支付。");
    expect(block.templatePlaceholders).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "semantic_blank", label: "工作内容或地点", sourceText: " " }),
      expect.objectContaining({ kind: "semantic_blank", label: "选项", sourceText: " " }),
      expect.objectContaining({ kind: "semantic_blank", label: "金额", sourceText: " " }),
      expect.objectContaining({ kind: "semantic_blank", label: "发薪日", sourceText: " " }),
    ]));
  });
});
