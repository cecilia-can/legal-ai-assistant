import { describe, expect, it } from "vitest";

import { pdfBlocksFromLines, repeatedPdfHeaderKeys } from "./parsers";

const state = () => ({ sections: [] as Array<{ level: number; text: string }> });

describe("PDF 语义折行规范化", () => {
  it("合并同一法条中因页面宽度折行的中文正文", () => {
    const blocks = pdfBlocksFromLines(8, [
      { text: "第八条乙方未按本合同附件四约定的时间付款，应当向甲方支", x: 72, y: 700, width: 350, height: 12 },
      { text: "付违约金，违约金按逾期未付款额的日万分之[待填写]计算，违约金自本", x: 72, y: 686, width: 350, height: 12 },
      { text: "合同的应付款期限之日次日起算至实际付款之日止。", x: 72, y: 672, width: 300, height: 12 },
    ], new Set(), state());

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      kind: "paragraph",
      sourcePage: 8,
      text: "第八条乙方未按本合同附件四约定的时间付款，应当向甲方支付违约金，违约金按逾期未付款额的日万分之[待填写]计算，违约金自本合同的应付款期限之日次日起算至实际付款之日止。",
    });
  });

  it("保留章节和列表项作为语义边界", () => {
    const blocks = pdfBlocksFromLines(1, [
      { text: "第一条买受人应当按约定支付价款。", x: 72, y: 700, width: 280, height: 12 },
      { text: "1、逾期付款的，应承担违约责任。", x: 72, y: 670, width: 240, height: 12 },
      { text: "第二章违约责任", x: 200, y: 630, width: 100, height: 12 },
    ], new Set(), state());

    expect(blocks.map((block) => [block.kind, block.text])).toEqual([
      ["paragraph", "第一条买受人应当按约定支付价款。"],
      ["list-item", "1、逾期付款的，应承担违约责任。"],
      ["heading", "第二章违约责任"],
    ]);
  });

  it("前一视觉行未结束且行距正常时不把续行误判为标题", () => {
    const blocks = pdfBlocksFromLines(8, [
      { text: "第九条甲方于年月日之前将该房屋交付给乙方。甲方如需提前交付该房屋的，甲、乙双方可另行协商约定。甲方向乙方", x: 90, y: 306, width: 416, height: 14 },
      { text: "交付该房屋应符合下列第项条件：", x: 90, y: 274, width: 239, height: 14 },
      { text: "（一）办理了房屋所有权初始登记，取得不动产权证（大产证）。", x: 118, y: 212, width: 395, height: 14 },
    ], new Set(), state());

    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({
      kind: "paragraph",
      text: "第九条甲方于年月日之前将该房屋交付给乙方。甲方如需提前交付该房屋的，甲、乙双方可另行协商约定。甲方向乙方交付该房屋应符合下列第项条件：",
    });
    expect(blocks[1]).toMatchObject({ kind: "list-item" });
  });

  it("不将页脚页码写入规范化正文", () => {
    const blocks = pdfBlocksFromLines(10, [
      { text: "第十条甲方向乙方保证在交付该房屋时：", x: 90, y: 135, width: 295, height: 14 },
      { text: "—10—", x: 104, y: 54, width: 56, height: 14 },
    ], new Set(), state());

    expect(blocks.map((block) => block.text)).toEqual(["第十条甲方向乙方保证在交付该房屋时："]);
  });

  it("目录与正文重复出现的章节标题不能被误删为页眉", () => {
    const repeated = repeatedPdfHeaderKeys([
      { lines: [{ text: "第二章管辖" }, { text: "第一节级别管辖" }, { text: "中华人民共和国民事诉讼法" }] },
      { lines: [{ text: "第二章管辖" }, { text: "第一节级别管辖" }, { text: "中华人民共和国民事诉讼法" }] },
    ]);

    expect(repeated.has("第二章管辖")).toBe(false);
    expect(repeated.has("第一节级别管辖")).toBe(false);
    expect(repeated.has("中华人民共和国民事诉讼法")).toBe(true);
  });

  it("短页中的唯一正文不能因同时属于页首和页尾而被当作重复页眉", () => {
    const repeated = repeatedPdfHeaderKeys([
      { lines: [{ text: "民事诉讼法（试行）》同时废止。" }, { text: "－80－" }] },
    ]);

    expect(repeated.has("民事诉讼法（试行）》同时废止。")).toBe(false);
  });

  it("保留重复页眉并标记为不参与检索的版面文本", () => {
    const blocks = pdfBlocksFromLines(2, [
      { text: "中华人民共和国民事诉讼法", x: 230, y: 720, width: 140, height: 12 },
      { text: "第一条为了保护当事人的诉讼权利，制定本法。", x: 72, y: 680, width: 320, height: 12 },
    ], new Set(["中华人民共和国民事诉讼法"]), state());

    expect(blocks[0]).toMatchObject({ text: "中华人民共和国民事诉讼法", layoutRole: "header" });
    expect(blocks[1]).toMatchObject({ text: "第一条为了保护当事人的诉讼权利，制定本法。" });
  });

  it("重复出现的完整正文句子不能被标记为页眉页脚", () => {
    const repeated = repeatedPdfHeaderKeys([
      { lines: [{ text: "但是法律另有规定或者当事人另有约定的除外。" }] },
      { lines: [{ text: "但是法律另有规定或者当事人另有约定的除外。" }] },
    ]);

    expect(repeated.has("但是法律另有规定或者当事人另有约定的除外。")).toBe(false);
  });

  it("从被重复水印覆盖的正文行剥离水印并保留审计块", () => {
    const blocks = pdfBlocksFromLines(1, [
      { text: "人民法院案例库人民法院案例库", x: 120, y: 700, width: 180, height: 12 },
      { text: "合同履行地应人民法院案例库人民法院案例库该如何认定。", x: 72, y: 670, width: 360, height: 12 },
    ], new Set(["人民法院案例库人民法院案例库"]), state());

    expect(blocks.filter((block) => block.layoutRole === "watermark").map((block) => block.text)).toContain("人民法院案例库人民法院案例库");
    expect(blocks.some((block) => block.text === "合同履行地应该如何认定。")).toBe(true);
  });
});
