export const NORMALIZED_DOCUMENT_SCHEMA_VERSION = "document-normalized-v2";

export type DocumentSourceType = "pdf" | "docx" | "doc" | "html" | "txt";
export type ExtractionMethod = "native" | "ocr";
export type PdfPageClassification = "text" | "image_only" | "mixed";
export type DocumentProcessingStatus =
  | "pending"
  | "processing"
  | "ocr_processing"
  | "succeeded"
  | "failed"
  | "manual_review"
  | "ocr_failed";

export type NormalizedBlockKind =
  | "heading"
  | "paragraph"
  | "list-item"
  | "table"
  | "text";

export type NormalizedSemanticRole =
  | "case_keywords"
  | "case_holding"
  | "case_facts"
  | "case_issues"
  | "case_judgment"
  | "case_reasoning"
  | "case_index";

/** A derived marker for a field deliberately left blank in a contract template. */
export type TemplatePlaceholderKind = "underline" | "ellipsis" | "fill_line" | "empty_table_cell" | "semantic_blank";

/** Geometry extracted from PDF drawing operators; coordinates use PDF space. */
export interface PdfLayoutFeature {
  kind: "horizontal_line" | "vertical_line" | "table_cell";
  bbox: [number, number, number, number];
  source: "pdf_operator_list";
}

export interface TemplatePlaceholderDescriptor {
  kind: TemplatePlaceholderKind;
  /** Nearby source label when extraction makes one available; never inferred. */
  label?: string;
  /** The extracted placeholder characters, or an empty string for a layout/semantic blank. */
  sourceText: string;
  /** Character offsets within the block when the source has a text range. */
  charFrom?: number;
  charTo?: number;
  /** PDF geometry for a blank table cell or vector fill line, when available. */
  sourceBbox?: [number, number, number, number];
  /** Signals that this is parser-derived metadata rather than contract content. */
  derived: true;
}

export interface NormalizedBlock {
  kind: NormalizedBlockKind;
  text: string;
  locator?: string;
  sourcePage?: number | null;
  /** End page when a source paragraph crosses a rendered PDF page boundary. */
  sourcePageEnd?: number | null;
  sectionPath?: string[];
  articleNumber?: string;
  /** Source paragraph semantics, retained independently of chunking heuristics. */
  paragraphType?: "heading" | "body" | "list-item" | "table" | "text";
  /** Word outline level / heading level, when the source provides one. */
  headingLevel?: number;
  /** Word automatic-numbering metadata, when the paragraph uses a list definition. */
  listLevel?: number;
  listId?: string;
  listNumber?: string;
  numberingText?: string;
  /** Optional domain enrichment; generic heading detection does not depend on it. */
  semanticRole?: NormalizedSemanticRole;
  /** Layout-derived confidence that this block is a heading. */
  headingConfidence?: number;
  /** True when this block continues a paragraph that began on the preceding PDF page. */
  continuesPreviousParagraph?: boolean;
  bbox?: [number, number, number, number] | null;
  /** Transient PDF text geometry used while layout normalization reconstructs fields. */
  layoutTextRuns?: Array<{ text: string; x: number; y: number; width: number; height: number }>;
  /** Text-layer value before a geometry-verified template-layout correction. */
  rawText?: string;
  confidence?: number | null;
  /** Template fields deliberately left unfilled; source text itself is unchanged. */
  templatePlaceholders?: TemplatePlaceholderDescriptor[];
  /** Standalone fill-line artifact in a contract template; retained for audit. */
  templateLayoutArtifact?: "blank_line";
  /** Repeated running text retained for audit but excluded from retrieval chunks. */
  layoutRole?: "header" | "footer" | "watermark";
}

export interface NormalizedPage {
  pageNumber: number | null;
  text: string;
  blocks: NormalizedBlock[];
  /** Optional vector layout retained for audit and template normalization. */
  layoutFeatures?: PdfLayoutFeature[];
}

export interface NormalizedDocument {
  schemaVersion: typeof NORMALIZED_DOCUMENT_SCHEMA_VERSION;
  sourceType: DocumentSourceType;
  extractionMethod: ExtractionMethod;
  pages: NormalizedPage[];
  metadata: {
    title?: string;
    /** Business category persisted on Document and used for chunking strategy selection. */
    category?: string;
    categoryConfidence?: number;
    categorySignals?: string[];
    suggestedCategory?: string;
    needsCategoryReview?: boolean;
    categorySource?: "explicit" | "inferred";
    originalFilename?: string;
    sourceUri?: string;
    sourceIdentifier?: string;
    pdfPageClassification?: PdfPageClassification;
    /** A PDF rendered from Word is the authoritative page-location source. */
    renderedPdfUri?: string;
    pageLocationSource?: "pdf-render" | "native" | "unavailable";
    pageLocationWarning?: string;
    ocrEngine?: string;
    ocrVersion?: string;
    ocrLanguages?: string;
    ocrConfidence?: number | null;
  };
}

export interface ParserOutput {
  normalized: NormalizedDocument;
  pdfPageClassification?: PdfPageClassification;
  imageOnlyPageNumbers?: number[];
}

export interface IngestionConfig {
  sourceRoot?: string;
  artifactRoot: string;
  ocrCommand: string;
  tesseractCommand: string;
  officeCommand: string;
  documentRenderTimeoutMs: number;
  ocrLanguages: string;
  ocrTimeoutMs: number;
  pdfTextCoverageThreshold: number;
}

export interface IngestDocumentInput {
  knowledgeBaseId: string;
  filePath: string;
  userId?: string;
  sourceIdentifier?: string;
  sourceUri?: string;
  title?: string;
  category?: string;
  forceReprocess?: boolean;
  config?: Partial<IngestionConfig>;
}

export interface IngestDocumentResult {
  created: boolean;
  documentId: string;
  status: DocumentProcessingStatus | "duplicate";
  extractionMethod?: ExtractionMethod;
  normalizedUri?: string;
  imageOnlyPageNumbers?: number[];
}
