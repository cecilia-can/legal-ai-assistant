import "dotenv/config";
import path from "node:path";

import { prisma } from "../lib/db";
import { getIngestionConfig } from "../lib/documents/ingestion/config";
import { annotateContractTemplatePlaceholders } from "../lib/documents/ingestion/template-placeholders";
import { readNormalizedArtifact, writeNormalizedArtifact } from "../lib/documents/ingestion/storage";

function option(args: string[], name: string) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} 需要一个值。`);
  return value;
}

async function main() {
  const documentId = option(process.argv.slice(2), "--document");
  if (!documentId) throw new Error("用法：tsx scripts/renormalize-contract-template.ts --document <id>");

  const document = await prisma.document.findUnique({
    where: { id: documentId }, select: { id: true, normalizedUri: true },
  });
  if (!document?.normalizedUri) throw new Error("文档不存在或没有可用的规范化产物。");

  const config = getIngestionConfig();
  const sourcePath = path.resolve(config.artifactRoot, document.normalizedUri);
  if (!sourcePath.startsWith(`${config.artifactRoot}${path.sep}`)) throw new Error("规范化产物路径不合法。");

  const source = await readNormalizedArtifact(sourcePath);
  const normalized = annotateContractTemplatePlaceholders({
    ...source,
    metadata: {
      ...source.metadata,
      category: "合同",
      categoryConfidence: 1,
      categorySignals: ["合同模板语义空位重规范化"],
      needsCategoryReview: false,
      categorySource: "inferred",
    },
  }, "合同");
  const artifact = await writeNormalizedArtifact(document.id, normalized, config);

  await prisma.document.update({
    where: { id: document.id },
    data: {
      status: "succeeded", errorMessage: null, category: "合同",
      normalizationVersion: normalized.schemaVersion,
      normalizedUri: artifact.relativeUri,
      normalizedContentHash: artifact.contentHash,
    },
  });
  console.log(JSON.stringify({ documentId: document.id, normalizedUri: artifact.relativeUri, normalizedContentHash: artifact.contentHash }, null, 2));
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; })
  .finally(async () => prisma.$disconnect());
