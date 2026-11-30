import { readFile } from "node:fs/promises";

import { extractPdfPages } from "@/lib/documents/ingestion/parsers";
import { normalizeContractPdfTemplateLayout } from "@/lib/documents/ingestion/template-pdf-layout";
import type { NormalizedDocument } from "@/lib/documents/ingestion/types";

async function main() {
  const filePath = process.argv[2];
  if (!filePath) throw new Error("用法：tsx scripts/verify-template-pdf-layout.ts <PDF路径>");
  const extracted = await extractPdfPages(await readFile(filePath));
  const source: NormalizedDocument = {
    schemaVersion: "document-normalized-v2",
    sourceType: "pdf",
    extractionMethod: "native",
    metadata: {},
    pages: extracted.pages,
  };
  const normalized = normalizeContractPdfTemplateLayout(source, "合同");
  console.log(JSON.stringify(normalized.pages.map((page) => ({
    pageNumber: page.pageNumber,
    layout: {
      horizontalLines: page.layoutFeatures?.filter((feature) => feature.kind === "horizontal_line").length ?? 0,
      verticalLines: page.layoutFeatures?.filter((feature) => feature.kind === "vertical_line").length ?? 0,
      tableCells: page.layoutFeatures?.filter((feature) => feature.kind === "table_cell").length ?? 0,
    },
    correctedBlocks: page.blocks.filter((block) => block.rawText).map((block) => ({
      text: block.text,
      rawText: block.rawText,
      artifact: block.templateLayoutArtifact,
      placeholders: block.templatePlaceholders,
    })),
  })), null, 2));
}

void main();
