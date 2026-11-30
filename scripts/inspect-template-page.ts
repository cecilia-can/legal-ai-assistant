import { readFile } from "node:fs/promises";

import { extractPdfPages } from "@/lib/documents/ingestion/parsers";

async function main() {
  const [filePath, value] = process.argv.slice(2);
  if (!filePath || !value) throw new Error("用法：tsx scripts/inspect-template-page.ts <PDF路径> <页码>");
  const pageNumber = Number(value);
  const extracted = await extractPdfPages(await readFile(filePath));
  const page = extracted.pages.find((candidate) => candidate.pageNumber === pageNumber);
  if (!page) throw new Error("页码不存在");
  console.log(JSON.stringify({
    blocks: page.blocks.map((block) => ({ text: block.text, bbox: block.bbox, runs: block.layoutTextRuns })),
    horizontalLines: page.layoutFeatures?.filter((feature) => feature.kind === "horizontal_line"),
  }, null, 2));
}

void main();
