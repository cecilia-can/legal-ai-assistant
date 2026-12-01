import type {
  NormalizedBlock,
  NormalizedDocument,
  TemplatePlaceholderDescriptor,
} from "./types";

export const TEMPLATE_PLACEHOLDER_TOKEN = "[待填写]";

const UNDERLINE = /[_＿]{3,}/g;
const TEMPLATE_ELLIPSIS = /^(?:第[零〇一二三四五六七八九十百千万\d]+条\s*)?([^：:\n。；]{1,40})[：:]\s*((?:…{1,}|\.{3,}))\s*$/gm;
const SEMANTIC_BLANKS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /(?:乙方工作岗位是|岗位职责为|工作地点为)([ \u3000]+)(?=[，。；：])/g, label: "工作内容或地点" },
  { pattern: /(?:计件单价为|工资为|报酬为|金额为)([ \u3000]+)(?=元)/g, label: "金额" },
  { pattern: /(?:以下|下列)第([ \u3000]+)(?=种)/g, label: "选项" },
  { pattern: /第([ \u3000]+)(?=种(?:工时制度|方式))/g, label: "选项" },
  { pattern: /每月([ \u3000]+)(?=日前)/g, label: "发薪日" },
  { pattern: /(?:自|从|至)([ \u3000]+)(?=[年月日])/g, label: "日期" },
];

function cleanLabel(value: string | undefined) {
  const label = value?.replace(/[_＿]+/g, "").replace(/^[\s、.．:：]+|[\s、.．:：]+$/g, "").trim();
  return label && label.length <= 40 ? label : undefined;
}

function labelBefore(text: string, offset: number) {
  const prefix = text.slice(Math.max(0, offset - 48), offset);
  return cleanLabel(/([^\n：:]{1,40})[：:]?\s*$/.exec(prefix)?.[1]);
}

function detectedTextPlaceholders(text: string): TemplatePlaceholderDescriptor[] {
  const placeholders: TemplatePlaceholderDescriptor[] = [];
  for (const match of text.matchAll(UNDERLINE)) {
    const sourceText = match[0];
    const charFrom = match.index ?? 0;
    placeholders.push({
      kind: "underline",
      label: labelBefore(text, charFrom),
      sourceText,
      charFrom,
      charTo: charFrom + sourceText.length,
      derived: true,
    });
  }
  for (const match of text.matchAll(TEMPLATE_ELLIPSIS)) {
    const sourceText = match[2];
    const charFrom = (match.index ?? 0) + match[0].lastIndexOf(sourceText);
    placeholders.push({
      kind: "ellipsis",
      label: cleanLabel(match[1]),
      sourceText,
      charFrom,
      charTo: charFrom + sourceText.length,
      derived: true,
    });
  }
  return placeholders;
}

/**
 * Legacy .doc readers can flatten an underlined fill field to a normal space.
 * Only mark a blank when it appears in a contract-specific field expression;
 * a generic whitespace run is never enough evidence.
 */
function detectedSemanticBlanks(text: string): TemplatePlaceholderDescriptor[] {
  const placeholders: TemplatePlaceholderDescriptor[] = [];
  for (const { pattern, label } of SEMANTIC_BLANKS) {
    for (const match of text.matchAll(pattern)) {
      const sourceText = match[1] ?? "";
      if (!sourceText) continue;
      const charFrom = (match.index ?? 0) + match[0].lastIndexOf(sourceText);
      placeholders.push({
        kind: "semantic_blank",
        label,
        sourceText,
        charFrom,
        charTo: charFrom + sourceText.length,
        derived: true,
      });
    }
  }
  return placeholders;
}

function detectedEmptyTableCells(block: NormalizedBlock): TemplatePlaceholderDescriptor[] {
  if (block.kind !== "table") return [];
  const rows = block.text.split(/\r?\n/).map((row) => row.split("|").map((cell) => cell.trim()));
  const headers = rows[0] ?? [];
  return rows.slice(1).flatMap((cells) => cells.flatMap((cell, index) => {
    if (cell) return [];
    return [{
      kind: "empty_table_cell" as const,
      label: cleanLabel(headers[index]),
      sourceText: "",
      derived: true as const,
    }];
  }));
}

function unique(placeholders: TemplatePlaceholderDescriptor[]) {
  const seen = new Set<string>();
  return placeholders.filter((placeholder) => {
    const key = `${placeholder.kind}|${placeholder.label ?? ""}|${placeholder.charFrom ?? ""}|${placeholder.charTo ?? ""}|${placeholder.sourceText}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function replaceTextPlaceholders(text: string, placeholders: TemplatePlaceholderDescriptor[]) {
  const ranges = placeholders
    .filter((placeholder) => placeholder.charFrom !== undefined && placeholder.charTo !== undefined)
    .sort((left, right) => (right.charFrom ?? 0) - (left.charFrom ?? 0));
  let result = text;
  for (const placeholder of ranges) {
    const from = placeholder.charFrom ?? 0;
    const to = placeholder.charTo ?? from;
    result = `${result.slice(0, from)}${TEMPLATE_PLACEHOLDER_TOKEN}${result.slice(to)}`;
  }
  return result;
}

function annotateBlock(block: NormalizedBlock): NormalizedBlock {
  // Some PDF text layers map a drawn fill line to a standalone ellipsis.
  // Keep the extracted block for audit but exclude it from retrieval units.
  if (/^(?:…+|\.{3,})$/.test(block.text.trim())) {
    return { ...block, templateLayoutArtifact: "blank_line" };
  }
  const placeholders = unique([
    ...(block.templatePlaceholders ?? []),
    ...detectedTextPlaceholders(block.text),
    ...detectedSemanticBlanks(block.text),
    ...detectedEmptyTableCells(block),
  ]);
  if (!placeholders.length) return block;
  const hasTextPlaceholder = placeholders.some((placeholder) =>
    placeholder.kind === "underline" || placeholder.kind === "ellipsis" || placeholder.kind === "semantic_blank",
  );
  return {
    ...block,
    ...(hasTextPlaceholder ? {
      rawText: block.rawText ?? block.text,
      text: replaceTextPlaceholders(block.text, placeholders),
    } : {}),
    templatePlaceholders: placeholders,
  };
}

/**
 * Adds conservative, derived placeholder metadata only to documents known to
 * be contracts. Raw source values remain separately auditable after display
 * text receives a uniform placeholder token.
 */
export function annotateContractTemplatePlaceholders(
  document: NormalizedDocument,
  category: string,
): NormalizedDocument {
  if (!/合同|协议/i.test(category)) return document;
  return {
    ...document,
    pages: document.pages.map((page) => {
      const blocks = page.blocks.map(annotateBlock);
      return { ...page, blocks, text: blocks.map((block) => block.text).filter(Boolean).join("\n") };
    }),
  };
}
