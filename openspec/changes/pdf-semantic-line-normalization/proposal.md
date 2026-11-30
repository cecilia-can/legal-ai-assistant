## Why

Native PDF extraction retains visual line wrapping in the normalized body. A line that wraps because of page width is not a semantic paragraph boundary, yet it can fragment legal clauses, impair keyword matching, and make chunk boundaries depend on PDF layout.

## What Changes

- Add semantic line normalization for native PDF text before normalized artifacts are persisted.
- Join visual continuation lines within the same paragraph while preserving headings, legal provisions, list items, table rows, placeholders, and source provenance.
- Retain repeated running headers and footers as auditable layout-marked blocks rather than deleting them; exclude only marked layout text from retrieval chunks.
- Add regression coverage for wrapped clauses and for real semantic boundaries.
- Re-normalize and re-chunk the existing corpus only after the normalization output passes representative review; embeddings remain out of scope.

## Capabilities

### New Capabilities

- `pdf-semantic-line-normalization`: Restores logical paragraph text from PDF visual-line extraction without erasing legal document structure.

### Modified Capabilities

- `document-ingestion`: Normalized native-PDF content distinguishes visual wrapping from semantic line boundaries.

## Impact

- Affects native-PDF parsing and normalized artifacts in `lib/documents/ingestion/`.
- Requires re-normalization and rechunking of the existing corpus after verification.
- Does not change original files, OCR behavior, or embedding generation.
