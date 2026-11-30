import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

type Corpus = { documents: { sourceIdentifier: string; chunks: { text: string }[] }[] };

function splitSentences(text: string, maxLength: number) {
  const sentences = text.match(/[^。！？!?；;]+[。！？!?；;]?/g) ?? [text];
  const parts: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (current && current.length + sentence.length > maxLength) { parts.push(current); current = ""; }
    if (sentence.length > maxLength) {
      for (let start = 0; start < sentence.length; start += maxLength) parts.push(sentence.slice(start, start + maxLength));
    } else current += sentence;
  }
  if (current) parts.push(current);
  return parts;
}

async function main() {
  const corpus = JSON.parse(await readFile(resolve("data/retrieval-evaluation/corpus.json"), "utf8")) as Corpus;
  const units = corpus.documents.flatMap((document) => document.chunks.map((chunk) => ({ source: document.sourceIdentifier, text: chunk.text })));
  const longClause = `第七条 交付资料。${"乙方应提供清单并记录签收时间；甲方可以核对清单并提出书面异议。".repeat(40)}`;
  const scenarios = [
    { name: "现行长度", max: 1800, overlap: 0 },
    { name: "较短切片", max: 900, overlap: 0 },
    { name: "较短切片含重叠", max: 900, overlap: 120 },
  ].map((scenario) => {
    const measure = (texts: string[]) => {
      const parts = texts.flatMap((text) => splitSentences(text, scenario.max));
      const duplicateCharacters = texts.reduce((sum, text) => sum + Math.max(0, splitSentences(text, scenario.max).length - 1) * scenario.overlap, 0);
      return { count: parts.length, maxCharacters: Math.max(...parts.map((part) => part.length)), duplicateCharacters };
    };
    return { ...scenario, corpus: measure(units.map((unit) => unit.text)), longSyntheticClause: measure([longClause]) };
  });
  const report = { note: "仅比较结构单元长度与重叠成本；未重新生成向量，不代表检索质量。", corpusUnits: units.length, corpusMaxCharacters: Math.max(...units.map((unit) => unit.text.length)), scenarios };
  await writeFile(resolve("data/retrieval-evaluation/reports/chunking-study.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
