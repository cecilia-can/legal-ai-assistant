import type {
  NormalizedBlock,
  NormalizedDocument,
  PdfLayoutFeature,
  TemplatePlaceholderDescriptor,
} from "./types";
import { TEMPLATE_PLACEHOLDER_TOKEN } from "./template-placeholders";

function lineCenter(feature: PdfLayoutFeature) {
  return (feature.bbox[1] + feature.bbox[3]) / 2;
}

function labelFromClause(text: string) {
  const label = text.replace(/[：:][\s\S]*$/, "").replace(/^第[零〇一二三四五六七八九十百千万\d]+条\s*/, "").trim();
  return label && label.length <= 40 ? label : undefined;
}

function unique(placeholders: TemplatePlaceholderDescriptor[]) {
  const seen = new Set<string>();
  return placeholders.filter((placeholder) => {
    const key = `${placeholder.kind}|${placeholder.label ?? ""}|${placeholder.sourceText}|${placeholder.charFrom ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function matchingFillLines(block: NormalizedBlock, features: PdfLayoutFeature[]) {
  if (!block.bbox) return undefined;
  const [, bottom, right, top] = block.bbox;
  const center = (bottom + top) / 2;
  return features.filter((feature) =>
    feature.kind === "horizontal_line" &&
    Math.abs(lineCenter(feature) - center) <= Math.max(8, (top - bottom) * 0.8) &&
    feature.bbox[2] >= block.bbox![0] - 2 &&
    feature.bbox[0] <= right + 25,
  );
}

function normalizeBlock(block: NormalizedBlock, features: PdfLayoutFeature[]): NormalizedBlock | undefined {
  const text = block.text.trim();
  const fillLines = matchingFillLines(block, features) ?? [];
  if (!fillLines.length) return block;

  // A short isolated ellipsis whose baseline is exactly on a vector rule is
  // a text-layer representation of that rule, not author-provided wording.
  if (/^(?:…+|\.{3,})$/.test(text)) {
    return {
      ...block,
      rawText: block.rawText ?? block.text,
      text: TEMPLATE_PLACEHOLDER_TOKEN,
      templateLayoutArtifact: "blank_line",
    };
  }

  const markers = [...block.text.matchAll(/…+|\.{3,}/g)];
  // Text-layer placeholder glyphs must have a corresponding drawn rule on
  // this baseline. A line with prose ellipses is not changed.
  const hasLeadingArtifact = (markers[0]?.index ?? -1) === 0;
  const verifiedMarkers = hasLeadingArtifact ? markers.slice(1) : markers;
  if (!markers.length || !verifiedMarkers.length || verifiedMarkers.length > fillLines.length) return block;
  const cleaned = block.text
    .replace(/…+|\.{3,}/g, (marker, offset: number) => hasLeadingArtifact && offset === 0 ? "" : TEMPLATE_PLACEHOLDER_TOKEN)
    .replace(/[ \t]{2,}/g, " ")
    .trimEnd();
  if (!cleaned) return block;
  const placeholders = verifiedMarkers.map((marker, index): TemplatePlaceholderDescriptor => {
    const prefix = block.text.slice(0, marker.index ?? 0);
    const localLabel = /([^：:\n]{1,40})[：:]\s*$/.exec(prefix)?.[1]?.replace(/…+|\.{3,}/g, "").trim();
    return {
      kind: "fill_line",
      label: localLabel ? labelFromClause(`${localLabel}：`) : (verifiedMarkers.length === 1 ? labelFromClause(cleaned) : undefined),
      sourceText: marker[0],
      charFrom: marker.index,
      charTo: (marker.index ?? 0) + marker[0].length,
      sourceBbox: fillLines[Math.min(index, fillLines.length - 1)]!.bbox,
      derived: true,
    };
  });
  return {
    ...block,
    rawText: block.rawText ?? block.text,
    text: cleaned,
    templatePlaceholders: unique([...(block.templatePlaceholders ?? []), ...placeholders]),
  };
}

function tokeniseGeometryOnlyFields(block: NormalizedBlock, features: PdfLayoutFeature[]): NormalizedBlock {
  if (!block.layoutTextRuns?.length || /[_＿]{3,}|…+|\.{3,}/.test(block.text)) return block;
  const runs = [...block.layoutTextRuns].sort((left, right) => right.y - left.y || left.x - right.x);
  const rows: Array<typeof runs> = [];
  for (const run of runs) {
    const row = rows.find((candidate) => Math.abs(candidate[0]!.y - run.y) <= Math.max(2, run.height * 0.45));
    if (row) row.push(run);
    else rows.push([run]);
  }
  const placeholders: TemplatePlaceholderDescriptor[] = [];
  const text = rows.map((row) => {
    const ordered = row.sort((left, right) => left.x - right.x);
    const lineFeatures = features
      .filter((feature) => feature.kind === "horizontal_line" && Math.abs(lineCenter(feature) - ordered[0]!.y) <= Math.max(8, ordered[0]!.height * 0.8))
      .filter((feature) => !ordered.some((run) => feature.bbox[0] < run.x + run.width - 2 && feature.bbox[2] > run.x + 2))
      .sort((left, right) => left.bbox[0] - right.bbox[0]);
    if (!lineFeatures.length) return ordered.map((run) => run.text).join("");
    let featureIndex = 0;
    let previousRight = Number.NEGATIVE_INFINITY;
    let result = "";
    for (const run of ordered) {
      while (featureIndex < lineFeatures.length && lineFeatures[featureIndex]!.bbox[2] <= run.x + 2) {
        const field = lineFeatures[featureIndex++]!;
        if (field.bbox[0] >= previousRight - 2) {
          result += TEMPLATE_PLACEHOLDER_TOKEN;
          placeholders.push({ kind: "fill_line", sourceText: "", sourceBbox: field.bbox, derived: true });
        }
      }
      result += run.text;
      previousRight = run.x + run.width;
    }
    while (featureIndex < lineFeatures.length) {
      const field = lineFeatures[featureIndex++]!;
      if (field.bbox[0] >= previousRight - 2) {
        result += TEMPLATE_PLACEHOLDER_TOKEN;
        placeholders.push({ kind: "fill_line", sourceText: "", sourceBbox: field.bbox, derived: true });
      }
    }
    return result;
  }).join("");
  if (!placeholders.length || text === block.text) return block;
  return {
    ...block,
    rawText: block.rawText ?? block.text,
    text,
    templatePlaceholders: unique([...(block.templatePlaceholders ?? []), ...placeholders]),
  };
}

function overlaps(first: [number, number, number, number], second: [number, number, number, number]) {
  return first[0] < second[2] && first[2] > second[0] && first[1] < second[3] && first[3] > second[1];
}

function attachEmptyTableCells(blocks: NormalizedBlock[], features: PdfLayoutFeature[]) {
  const cells = features.filter((feature) => feature.kind === "table_cell");
  return cells.reduce((next, cell) => {
    if (next.some((block) => block.bbox && overlaps(block.bbox, cell.bbox))) return next;
    const candidates = next
      .map((block, index) => ({ block, index }))
      .filter(({ block }) => block.bbox)
      .sort(({ block: left }, { block: right }) => {
        const center = (cell.bbox[1] + cell.bbox[3]) / 2;
        const leftDistance = Math.abs(((left.bbox![1] + left.bbox![3]) / 2) - center);
        const rightDistance = Math.abs(((right.bbox![1] + right.bbox![3]) / 2) - center);
        return leftDistance - rightDistance;
      });
    const nearest = candidates[0];
    if (!nearest || !nearest.block.bbox) return next;
    const descriptor: TemplatePlaceholderDescriptor = {
      kind: "empty_table_cell",
      sourceText: "",
      sourceBbox: cell.bbox,
      derived: true,
    };
    next[nearest.index] = {
      ...nearest.block,
      rawText: nearest.block.rawText ?? nearest.block.text,
      text: `${nearest.block.text}${TEMPLATE_PLACEHOLDER_TOKEN}`,
      templatePlaceholders: unique([...(nearest.block.templatePlaceholders ?? []), descriptor]),
    };
    return next;
  }, [...blocks]);
}

/**
 * Corrects only geometry-verified PDF text-layer artifacts in contract
 * templates. Raw text stays available on the affected block for audit.
 */
export function normalizeContractPdfTemplateLayout(
  document: NormalizedDocument,
  category: string,
): NormalizedDocument {
  if (!/合同|协议/i.test(category) || document.sourceType !== "pdf") return document;
  return {
    ...document,
    pages: document.pages.map((page) => {
      const features = page.layoutFeatures ?? [];
      if (!features.length) return page;
      const blocks = attachEmptyTableCells(page.blocks
        .map((block) => normalizeBlock(block, features))
        .filter((block): block is NormalizedBlock => Boolean(block)), features);
      const visibleBlocks = blocks.map((block) => {
        const normalized = tokeniseGeometryOnlyFields(block, features);
        const { layoutTextRuns, ...visible } = normalized;
        void layoutTextRuns;
        return visible;
      });
      return { ...page, blocks: visibleBlocks, text: visibleBlocks.map((block) => block.text).filter(Boolean).join("\n") };
    }),
  };
}
