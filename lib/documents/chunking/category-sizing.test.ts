import { describe, expect, it } from "vitest";

import { chunkSetFingerprint } from "./service-core";
import { createChunkCandidates, identifyStructure } from "./structure";
import type { PersistableChunk } from "./types";
import type { NormalizedDocument } from "../ingestion/types";

describe("类别化切片长度", () => {
  it("将超长裁判理由限制在 900 字以内并保留片段信息", () => {
    const reasoning = `裁判理由：${"本院认为合同约定应当履行。".repeat(100)}`;
    const document: NormalizedDocument = { schemaVersion: "document-normalized-v2", sourceType: "txt", extractionMethod: "native", metadata: {}, pages: [{ pageNumber: 1, text: reasoning, blocks: [{ kind: "heading", text: reasoning, sourcePage: 1 }] }] };
    const { strategy, nodes } = identifyStructure(document, "指导案例");
    const chunks = createChunkCandidates(nodes, { artifactRoot: ".", maxChunkCharacters: 1_800, strategyVersion: "test" }, strategy);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.text.length <= 900)).toBe(true);
    expect(chunks.every((chunk) => chunk.sectionPath.includes("裁判理由"))).toBe(true);
  });

  it("不会把 PDF 中被误标为标题的条款换行拆成孤立切片", () => {
    const lines = [
      "第八条乙方未按本合同附件四约定的时间付款，应当向甲方支",
      "付违约金，违约金按逾期未付款额的日万分之[待填写]计算，违约金自本",
      "合同的应付款期限之日次日起算至实际付款之日止。",
      "第九条甲方于[待填写]年[待填写]月[待填写]日之前将该房屋交付给乙方。",
    ];
    const document: NormalizedDocument = {
      schemaVersion: "document-normalized-v2", sourceType: "pdf", extractionMethod: "native", metadata: {},
      pages: [{ pageNumber: 1, text: lines.join("\n"), blocks: lines.map((text) => ({ kind: "heading" as const, text, sourcePage: 1 })) }],
    };
    const { strategy, nodes } = identifyStructure(document, "合同");
    const chunks = createChunkCandidates(nodes, { artifactRoot: ".", maxChunkCharacters: 1_800, strategyVersion: "test" }, strategy);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.text).toContain("违约金");
    expect(chunks[0]?.text).toContain("实际付款之日止");
  });

  it("司法解释中的并列条文不把前一条保留为章节路径祖先", () => {
    const lines = [
      "一、管辖",
      "第一条 民事诉讼法第十九条第一项规定的重大涉外案件。",
      "第十七条 已经离婚的中国公民，双方均定居国外。",
    ];
    const document: NormalizedDocument = {
      schemaVersion: "document-normalized-v2", sourceType: "html", extractionMethod: "native", metadata: {},
      pages: [{ pageNumber: null, text: lines.join("\n"), blocks: lines.map((text) => ({ kind: "paragraph" as const, text, sourcePage: null })) }],
    };
    const { nodes } = identifyStructure(document, "司法解释");
    const seventeenth = nodes.find((node) => node.text.startsWith("第十七条"));
    expect(seventeenth?.locator.headingPath).toEqual(["一、管辖", "第十七条 已经离婚的中国公民，双方均定居国外。"]);
  });

  it("同一章节内的新条文保留章节但替换前一条", () => {
    const lines = ["第一章总则", "第一节基本规定", "第一条甲。", "第二条乙。"];
    const document: NormalizedDocument = {
      schemaVersion: "document-normalized-v2", sourceType: "txt", extractionMethod: "native", metadata: {},
      pages: [{ pageNumber: 1, text: lines.join("\n"), blocks: lines.map((text) => ({ kind: "paragraph" as const, text, sourcePage: 1 })) }],
    };
    const { nodes } = identifyStructure(document, "法律");
    const second = nodes.find((node) => node.text.startsWith("第二条"));
    expect(second?.locator.headingPath).toEqual(["第一章总则", "第一节基本规定", "第二条乙。"]);
  });

  it("章节路径变化会使切片集不再被误判为可复用", () => {
    const base: PersistableChunk[] = [{
      ordinal: 0, text: "第十七条 内容。", sectionPath: "一、管辖 > 第十七条 内容。", contentHash: "hash", pageFrom: null, pageTo: null,
      locator: { pageFrom: null, pageTo: null, blockFrom: null, blockTo: null, charFrom: 0, charTo: 8, headingPath: ["一、管辖", "第十七条 内容。"] },
    }];
    const stale: PersistableChunk[] = [{ ...base[0]!, sectionPath: "一、管辖 > 第一条 内容。 > 第十七条 内容。", locator: { ...base[0]!.locator, headingPath: ["一、管辖", "第一条 内容。", "第十七条 内容。"] } }];
    expect(chunkSetFingerprint(stale)).not.toBe(chunkSetFingerprint(base));
  });

  it("保留用于审计的页眉页脚不进入检索切片", () => {
    const document: NormalizedDocument = {
      schemaVersion: "document-normalized-v2", sourceType: "pdf", extractionMethod: "native", metadata: {},
      pages: [{ pageNumber: 1, text: "中华人民共和国民事诉讼法\n第一章总则\n第一条内容。", blocks: [
        { kind: "text", text: "中华人民共和国民事诉讼法", sourcePage: 1, layoutRole: "header" },
        { kind: "heading", text: "第一章总则", sourcePage: 1 },
        { kind: "paragraph", text: "第一条内容。", sourcePage: 1 },
      ] }],
    };
    const { nodes } = identifyStructure(document, "法律");
    expect(nodes.map((node) => node.text)).toEqual(["第一章总则", "第一条内容。"]);
  });
});
