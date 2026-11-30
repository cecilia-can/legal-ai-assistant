## Context

The ingestion pipeline creates a normalized JSON artifact, then the structural chunker persists section-level chunks. Retrieval returns the stored chunk text and locator to `buildRagContext`. Contract templates are currently treated as ordinary text, leaving blank fields as punctuation, whitespace, or empty cells with no machine-readable meaning.

## Goals / Non-Goals

**Goals:**

- Detect reliable blank-field signals in contract-template text while preserving the extracted source text.
- Propagate a stable completeness signal to chunks and RAG context.
- Make answer grounding explicitly distinguish a located clause from an unfilled clause value.
- Cover the behavior with unit tests before external embedding is run.

**Non-Goals:**

- Infer, generate, or complete contractual terms.
- Convert every ellipsis into a placeholder; only template-context signals are classified.
- Re-OCR, mutate, or replace original files.
- Add a schema migration unless current JSON metadata cannot carry the state.

## Decisions

### Preserve evidence text; add derived metadata

Normalized blocks retain their extracted `text`. A derived placeholder descriptor records the signal, source locator, and optional nearby label. This keeps citations auditable and avoids replacing evidence with an interpretation.

Alternative: replacing all blanks with “待填写” in text. Rejected because it changes source evidence and makes generic placeholders disproportionately affect embedding similarity.

### Detect at normalization and propagate through chunks

The normalizer detects underscore runs, repeated blank cells, and template-position ellipses. Structural chunking aggregates descriptors intersecting each chunk and stores a boolean plus labels in chunk metadata. The parser does not decide legal meaning; it only reports the source’s incomplete-template state.

Alternative: detect only after retrieval. Rejected because raw chunk text has lost table/field context and every downstream consumer would need to repeat heuristic parsing.

### Separate retrieval text from model-facing status

Section heading and source text remain the primary retrieval signals. The RAG packet adds a short, explicit status such as “模板字段未填写：违约责任”, and the grounding instruction prohibits deriving concrete terms from it.

Alternative: inject “待填写” repeatedly into chunk text. Rejected because it adds noisy, identical tokens to many chunks.

## Risks / Trade-offs

- [False positives in ordinary prose] → restrict detection to repeated placeholders and contract strategy, and retain the raw evidence for review.
- [Table structure lost by PDF extraction] → support detected empty values where labels survive; do not invent a label when extraction cannot support one.
- [Existing chunks lack metadata] → increment the chunking strategy version so only re-chunked current artifacts are used.
- [Model overlooks status] → encode status in the source packet and add a direct, testable prompt instruction.

## Migration Plan

1. Add normalized and chunk metadata fields with backward-compatible optional defaults.
2. Increment the chunking strategy version and re-chunk affected template documents.
3. Generate embeddings only after new chunks are reviewed; rollback by selecting the prior active chunk set if required.

## Open Questions

- None for the initial conservative detector; ambiguous layout cases remain unlabelled rather than guessed.
