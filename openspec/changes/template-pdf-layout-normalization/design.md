## Context

The current parser groups PDF.js text items into lines and headings. It does not inspect page drawing commands, so graphical fill lines can be emitted by the text layer as punctuation and later treated as content. The industrial-sale template proves this failure mode.

## Goals / Non-Goals

**Goals:**

- Keep TypeScript as the primary ingestion implementation.
- Extract graphical line and rectangle geometry locally from PDF pages when the runtime supplies it.
- Associate a horizontal fill line with nearby contract-field text and emit a structured unfilled placeholder.
- Prevent drawing-derived text artifacts from entering searchable chunk text.

**Non-Goals:**

- Interpret handwriting or infer values absent from the PDF.
- Guarantee table recovery for every PDF producer.
- Use an external extraction service.

## Decisions

### Validate PDF.js vector geometry before adding another runtime

The parser will inspect `getOperatorList()` on real fixtures. If paths include usable coordinates, a local TS adapter converts stroke paths and rectangles into page geometry. If the Node PDF.js build does not return path arguments, the same TS pipeline will use a locally rendered-page geometry fallback; the normalized schema remains unchanged.

### Preserve raw extraction separately from retrieval content

The artifact records raw text blocks for audit and emits normalized content blocks only after filtering drawing-overlap artifacts. A candidate punctuation run is excluded from retrieval only when it overlaps a detected graphical fill line or matches a verified layout artifact pattern.

### Use geometry to distinguish fields and tables

Long horizontal strokes following nearby clause text become unfilled field descriptors. Intersecting horizontal and vertical strokes form candidate table cells; cells without text become unfilled cell descriptors. Ambiguous geometry produces a quality warning.

## Risks / Trade-offs

- [Node PDF.js operator path regression] → verify against the fixture first, then use a renderer fallback only for affected PDFs.
- [Decorative rules mistaken for fields] → require a nearby label or table-cell geometry before emitting a placeholder.
- [Higher parsing cost] → activate layout inspection only for PDF pages with suspicious extracted artifacts or contract category.

## Migration Plan

1. Add optional layout metadata to normalized blocks/pages.
2. Reprocess affected contract PDFs and create a new chunk strategy set.
3. Review fixture previews before enabling embeddings.

## Open Questions

- Which local renderer fallback supplies the most reliable line geometry if the installed PDF.js build omits operator arguments?
