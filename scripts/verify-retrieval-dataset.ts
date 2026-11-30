import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { allEvidenceLabels, evaluationDatasetSchema, matchesEvidence } from "../lib/rag/evaluation";

type Corpus = { version: string; documents: { sourceIdentifier: string; title: string; category: string; chunks: { sectionPath: string; article?: string; text: string }[] }[] };

async function main() {
  const dataset = evaluationDatasetSchema.parse(JSON.parse(await readFile(resolve("data/retrieval-evaluation/v1.json"), "utf8")));
  const corpus = JSON.parse(await readFile(resolve("data/retrieval-evaluation/corpus.json"), "utf8")) as Corpus;
  assert.equal(dataset.version, corpus.version);
  assert.deepEqual(new Set(dataset.cases.map((item) => item.kind)), new Set(["statute", "case", "contract", "no-answer"]));
  for (const testCase of dataset.cases) {
    for (const label of allEvidenceLabels(testCase)) {
      const found = corpus.documents.some((document) => document.sourceIdentifier === label.sourceIdentifier && document.chunks.some((chunk, index) => matchesEvidence({ sourceIdentifier: document.sourceIdentifier, sectionPath: chunk.sectionPath, locator: { article: chunk.article }, chunkId: `${document.sourceIdentifier}:${index}` }, label)));
      assert.ok(found, `评测标签无法映射到合成语料：${testCase.id}`);
    }
  }
  console.log(`合成评测集通过：${dataset.cases.length} 题，${corpus.documents.length} 个虚构文档。`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
