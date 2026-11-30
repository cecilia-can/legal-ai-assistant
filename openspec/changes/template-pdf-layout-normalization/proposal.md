## Why

Some text-native contract-template PDFs encode visual fill lines and table borders in ways that their text layer reports as punctuation or invalid characters. Text-only normalization therefore creates false content and cannot safely support downstream chunking or retrieval.

## What Changes

- Add local PDF layout inspection that combines text coordinates with PDF drawing operations.
- Represent detected fill lines and empty table cells as structured normalized blocks and placeholders.
- Reject or flag untrustworthy text-layer characters that overlap graphical fill lines.
- Add document-level layout quality signals before chunking is allowed.

## Capabilities

### New Capabilities

- `pdf-template-layout-normalization`: Extracts contract-template text, fill lines, and table geometry into a source-locatable normalized representation.

### Modified Capabilities

- `document-ingestion`: PDF normalization records layout-derived placeholders and quality findings before structural chunking.

## Impact

- Affects the PDF parser, normalized artifact schema, contract chunking input, quality review, and PDF fixtures.
- Uses the current Node.js/TypeScript runtime and PDF.js first; no external service or embedding is involved.
