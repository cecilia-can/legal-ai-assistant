## Why

One contract-template PDF encodes visually identical blank fields in two ways: literal underscore characters and graphical rules. The current normalized view preserves the first but omits the second, producing an inconsistent and misleading representation for reviewers and retrieval.

## What Changes

- Normalize verified underscore runs and geometry-derived fill lines to the same visible semantic token: `[待填写]`.
- Preserve source text and PDF geometry separately for audit while making normalized block text, previews, and chunks uniform.
- Reprocess the two approved contract templates and review the resulting chunks before any embedding work.

## Capabilities

### New Capabilities

- `template-placeholder-display`: Provides a uniform, source-traceable display and retrieval representation for intentionally blank contract-template fields.

### Modified Capabilities

- `document-ingestion`: Normalized contract-template text represents verified blank fields consistently rather than exposing source-specific underscore or drawing encodings.

## Impact

- Affects contract PDF normalization, placeholder metadata, chunk text and chunk previews.
- No new dependency, external service, embedding, or original-PDF mutation is involved.
