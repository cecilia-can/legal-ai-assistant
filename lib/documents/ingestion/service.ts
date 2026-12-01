import { readFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import type { Prisma } from "@/app/generated/prisma/client";

import { asIngestionError, DocumentIngestionError } from "./errors";
import { classifyDocumentCategory } from "./classification";
import { getIngestionConfig } from "./config";
import { runOcr } from "./ocr";
import { parseDocumentFile, parsePdfDocument, sourceTypeFromPath } from "./parsers";
import { attachRenderedPdfPageLocations, renderWordToPdf } from "./render";
import { annotateContractTemplatePlaceholders } from "./template-placeholders";
import { normalizeContractPdfTemplateLayout } from "./template-pdf-layout";
import {
  assertReadableFile,
  sha256File,
  writeNormalizedArtifact,
} from "./storage";
import type {
  DocumentProcessingStatus,
  IngestDocumentInput,
  IngestDocumentResult,
  IngestionConfig,
  NormalizedDocument,
} from "./types";

function defaultSourceIdentifier(filePath: string, config: IngestionConfig) {
  const resolved = path.resolve(filePath);
  const relative = config.sourceRoot
    ? path.relative(path.resolve(config.sourceRoot), resolved)
    : path.relative(process.cwd(), resolved) || path.basename(resolved);
  return relative.replaceAll(path.sep, "/");
}

function statusForError(error: DocumentIngestionError): DocumentProcessingStatus {
  switch (error.code) {
    case "OCR_FAILED":
      return "ocr_failed";
    case "MANUAL_REVIEW":
      return "manual_review";
    default:
      return "failed";
  }
}

function documentMetadata(
  normalized: NormalizedDocument,
  input: IngestDocumentInput,
  sourceIdentifier: string,
) {
  return {
    ...normalized.metadata,
    ...(input.category ? { category: input.category } : {}),
    originalFilename: path.basename(input.filePath),
    sourceIdentifier,
    sourceUri: input.sourceUri ?? normalized.metadata.sourceUri ?? sourceIdentifier,
  };
}

export async function ingestDocument(
  input: IngestDocumentInput,
  managed?: {
    documentId: string;
    artifactId: string;
    originalFilename: string;
    report(stage: string): Promise<void>;
    publish(data: Prisma.DocumentUpdateInput): Promise<void>;
  },
): Promise<IngestDocumentResult> {
  const config = getIngestionConfig(input.config);
  const knowledgeBase = await prisma.knowledgeBase.findUnique({
    where: { id: input.knowledgeBaseId },
    select: { id: true, scope: true, ownerId: true },
  });

  if (!knowledgeBase) {
    throw new DocumentIngestionError("KnowledgeBase 不存在。", "UNAUTHORIZED");
  }
  if (!input.userId) {
    throw new DocumentIngestionError("导入文档必须先通过用户身份校验。", "UNAUTHORIZED");
  }
  if (knowledgeBase.scope !== "system" && knowledgeBase.ownerId !== input.userId) {
    throw new DocumentIngestionError("无权向该 KnowledgeBase 导入文档。", "UNAUTHORIZED");
  }

  const filePath = await assertReadableFile(input.filePath, config);
  const contentHash = await sha256File(filePath);
  const sourceIdentifier =
    input.sourceIdentifier ?? defaultSourceIdentifier(filePath, config);
  const sourceType = sourceTypeFromPath(filePath);
  const previousVersionCount = await prisma.document.count({
    where: {
      knowledgeBaseId: input.knowledgeBaseId,
      sourceIdentifier,
    },
  });

  const existing = await prisma.document.findUnique({
    where: {
      knowledgeBaseId_sourceIdentifier_contentHash: {
        knowledgeBaseId: input.knowledgeBaseId,
        sourceIdentifier,
        contentHash,
      },
    },
    select: { id: true, status: true, extractionMethod: true, normalizedUri: true, normalizedContentHash: true },
  });
  const isRetryable =
    existing?.status === "failed" ||
    existing?.status === "ocr_failed" ||
    existing?.status === "manual_review" ||
    (input.forceReprocess === true && existing?.status === "succeeded");
  if (existing && !isRetryable && !managed) {
    return {
      created: false,
      documentId: existing.id,
      status: "duplicate",
      extractionMethod: (existing.extractionMethod ?? undefined) as
        | "native"
        | "ocr"
        | undefined,
      normalizedUri: existing.normalizedUri ?? undefined,
    };
  }

  const document = managed ? { id: managed.documentId } : isRetryable
    ? await prisma.document.update({
        where: { id: existing.id },
        data: {
          status: "pending",
          errorMessage: null,
          ...(input.category ? { category: input.category } : {}),
        },
        select: { id: true },
      })
    : await prisma.document.create({
        data: {
          knowledgeBaseId: input.knowledgeBaseId,
          uploadedByUserId: input.userId,
          originalFilename: path.basename(filePath),
          title: input.title,
          sourceIdentifier,
          sourceUri: input.sourceUri ?? sourceIdentifier,
          sourceType,
          category: input.category,
          contentHash,
          documentVersion: `v${previousVersionCount + 1}`,
          status: "pending",
        },
        select: { id: true },
      });

  try {
    if (managed) await managed.report("processing");
    else await prisma.document.update({
      where: { id: document.id },
      data: { status: "processing", errorMessage: null },
    });

    const metadata = {
      title: input.title,
      sourceUri: input.sourceUri ?? sourceIdentifier,
      sourceIdentifier,
    };
    let parsed = await parseDocumentFile(filePath, config, metadata);
    let normalized = parsed.normalized;
    let ocrUri: string | undefined;
    let ocrMetadata: {
      engine?: string;
      version?: string;
      languages?: string;
      confidence?: number | null;
    } = {};

    if (
      sourceType === "pdf" &&
      (parsed.imageOnlyPageNumbers?.length ?? 0) > 0
    ) {
      if (managed) await managed.report("ocr_processing");
      else await prisma.document.update({
        where: { id: document.id },
        data: { status: "ocr_processing", errorMessage: null },
      });

      const ocr = await runOcr(filePath, managed?.artifactId ?? document.id, config, {
        skipExistingText: parsed.pdfPageClassification === "mixed",
      });
      ocrUri = path
        .relative(config.artifactRoot, ocr.outputPath)
        .replaceAll(path.sep, "/");
      const ocrPdf = await readFile(ocr.outputPath);
      parsed = await parsePdfDocument(ocrPdf, metadata);
      if (
        (parsed.imageOnlyPageNumbers?.length ?? 0) >= parsed.normalized.pages.length ||
        parsed.normalized.pages.every((page) => !page.text)
      ) {
        throw new DocumentIngestionError(
          "OCR 完成但没有生成可读取的文字层。",
          "OCR_FAILED",
        );
      }
      normalized = {
        ...parsed.normalized,
        extractionMethod: "ocr",
        metadata: {
          ...parsed.normalized.metadata,
          ocrEngine: ocr.engine,
          ocrVersion: ocr.version,
          ocrLanguages: ocr.languages,
          ocrConfidence: ocr.confidence,
        },
      };
      ocrMetadata = {
        engine: ocr.engine,
        version: ocr.version,
        languages: ocr.languages,
        confidence: ocr.confidence,
      };
    }

    // DOCX XML deliberately has no physical page model. Render the original
    // Word file and use its PDF pages solely for paragraph citation locations.
    // Rendering is best-effort: text and structural normalization remain usable
    // on machines that do not have LibreOffice installed.
    if (sourceType === "docx" || sourceType === "doc") {
      try {
        const rendered = await renderWordToPdf(filePath, managed?.artifactId ?? document.id, config);
        const renderedPdf = await parsePdfDocument(await readFile(rendered.artifactPath), metadata);
        normalized = attachRenderedPdfPageLocations(normalized, renderedPdf.normalized);
        normalized.metadata = {
          ...normalized.metadata,
          renderedPdfUri: rendered.relativeUri,
          pageLocationSource: "pdf-render",
        };
      } catch (error) {
        normalized.metadata = {
          ...normalized.metadata,
          pageLocationSource: "unavailable",
          pageLocationWarning: error instanceof Error ? error.message : String(error),
        };
      }
    }

    normalized.metadata = documentMetadata(normalized, input, sourceIdentifier);
    if (managed) normalized.metadata.originalFilename = managed.originalFilename;
    const categoryClassification = classifyDocumentCategory({
      normalized,
      // Uploaded files are stored under UUIDs. Preserve the human filename as
      // the classification signal, otherwise “劳动合同模板.doc” becomes opaque.
      filePath: path.join(path.dirname(filePath), managed?.originalFilename ?? input.title ?? path.basename(filePath)),
      explicitCategory: input.category,
    });
    normalized = normalizeContractPdfTemplateLayout(normalized, categoryClassification.category);
    normalized = annotateContractTemplatePlaceholders(normalized, categoryClassification.category);
    normalized.metadata = {
      ...normalized.metadata,
      category: categoryClassification.category,
      categoryConfidence: categoryClassification.confidence,
      categorySignals: categoryClassification.signals,
      ...(categoryClassification.suggestedCategory ? { suggestedCategory: categoryClassification.suggestedCategory } : {}),
      needsCategoryReview: categoryClassification.needsReview,
      categorySource: categoryClassification.source,
    };
    if (Buffer.byteLength(JSON.stringify(normalized), "utf8") > 80 * 1024 * 1024) throw new DocumentIngestionError("规范化产物超过 80 MiB 限制。", "INVALID_INPUT");
    const artifact = await writeNormalizedArtifact(managed?.artifactId ?? document.id, normalized, config);
    const status: DocumentProcessingStatus = "succeeded";

    const publishedData: Prisma.DocumentUpdateInput = {
        status,
        errorMessage: null,
        category: categoryClassification.category,
        parserVersion: "document-ingestion-v4",
        normalizationVersion: normalized.schemaVersion,
        normalizedUri: artifact.relativeUri,
        normalizedContentHash: artifact.contentHash,
        extractionMethod: normalized.extractionMethod,
        ocrEngine: ocrMetadata.engine,
        ocrVersion: ocrMetadata.version,
        ocrLanguages: ocrMetadata.languages,
        ocrConfidence: ocrMetadata.confidence,
        metadata: {
          ...normalized.metadata,
          ocrUri,
          imageOnlyPageNumbers: parsed.imageOnlyPageNumbers ?? [],
          pdfPageClassification: parsed.pdfPageClassification,
        },
    };
    if (managed) await managed.publish(publishedData);
    else await prisma.$transaction(async (db) => {
      if (existing?.normalizedContentHash !== artifact.contentHash || existing?.extractionMethod === "ocr" || normalized.extractionMethod === "ocr") {
        await db.documentChunkSet.updateMany({ where: { documentId: document.id, status: "active" }, data: { status: "superseded", activatedAt: null } });
      }
      await db.document.update({ where: { id: document.id }, data: {
        ...publishedData, ocrOriginalNormalizedUri: null, reviewedNormalizedHash: null,
        reviewedAt: null, reviewedByUserId: null,
      } });
    });

    return {
      created: !isRetryable,
      documentId: document.id,
      status,
      extractionMethod: normalized.extractionMethod,
      normalizedUri: artifact.relativeUri,
      imageOnlyPageNumbers: parsed.imageOnlyPageNumbers,
    };
  } catch (error) {
    const ingestionError = asIngestionError(error);
    if (!managed) await prisma.document.update({
      where: { id: document.id },
      data: {
        status: statusForError(ingestionError),
        errorMessage: ingestionError.message,
        parserVersion: "document-ingestion-v4",
      },
    });
    throw ingestionError;
  }
}
