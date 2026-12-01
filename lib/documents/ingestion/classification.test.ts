import { describe, expect, it } from "vitest";
import { classifyDocumentCategory } from "./classification";
import type { NormalizedDocument } from "./types";

const contract: NormalizedDocument = {
  schemaVersion: "document-normalized-v2", sourceType: "doc", extractionMethod: "native", metadata: {},
  pages: [{ pageNumber: 1, text: "甲方（用人单位）\n乙方（劳动者）\n第一条 劳动合同期限", blocks: [] }],
};

describe("文档类别判定", () => {
  it("不会将上传界面的默认通用类别覆盖劳动合同模板的分类", () => {
    const result = classifyDocumentCategory({
      normalized: contract,
      filePath: "C:/uploads/劳动合同模板.doc",
      explicitCategory: "通用",
    });
    expect(result.category).toBe("合同");
    expect(result.source).toBe("inferred");
  });

  it("保留用户明确指定的非通用类别", () => {
    const result = classifyDocumentCategory({
      normalized: contract,
      filePath: "C:/uploads/劳动合同模板.doc",
      explicitCategory: "法规",
    });
    expect(result).toMatchObject({ category: "法规", source: "explicit" });
  });
});
