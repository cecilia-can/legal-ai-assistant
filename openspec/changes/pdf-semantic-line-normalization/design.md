## Context

The native PDF parser currently creates blocks from visual text layout. A narrow page can therefore split a logical clause into many blocks and retain the line breaks in normalized JSON. Existing chunking can mitigate this for contracts, but every downstream consumer should receive a logical normalized body instead.

## Goals / Non-Goals

**Goals:** Restore continuous paragraph text before normalized artifacts are written; preserve legal structure and source ranges; make the behavior testable on wrapped clauses and headings.

**Non-Goals:** OCR correction, table reconstruction beyond the parser's existing table semantics, changing original PDFs, or generating embeddings.

## Decisions

- Add a native-PDF normalization pass after layout extraction and before template placeholder annotation. It operates on adjacent blocks on a page, so downstream chunking receives logical paragraphs.
- Join lines only when they are compatible continuations: neither line is a heading, provision marker, list item, table row, footer/page number, nor a completed sentence boundary. Chinese continuations join with no inserted space; Latin-word boundaries receive one space where needed.
- Preserve the first block's source start and the final block's source end, and record the joined text in one normalized block. This retains page and block provenance without preserving an artificial visual boundary.
- Keep uncertain boundaries separate. A false split is less harmful than merging two legal provisions or table rows.
- Retain confidently repeated non-structural page-edge text as a `header` or `footer` layout role. Downstream chunk construction ignores that role, while normalized artifacts retain it for inspection. Page-number-only lines remain removable.
- Treat a line ending in normal sentence punctuation as body text even when it repeats at page edges; repeated detection is reserved for label-like running text.
- When a recurring layout key is a repeated unit (for example a duplicated repository label) and overlays a body line, preserve it as a `watermark` artifact and remove only that exact repeated label from the body line.

## Risks / Trade-offs

- [A wrapped heading could be joined to body text] → classify recognizable legal headings, numbered provisions, lists, table rows, and terminal punctuation as hard boundaries.
- [A real paragraph may be split because it lacks punctuation] → retain adjacent paragraph breaks unless the parser identifies a continuation pattern.
- [Existing active artifacts become stale] → review representative normalized outputs, then explicitly re-normalize and re-chunk the corpus before embedding.
- [A running header is mistaken for meaningful body text] → mark and exclude it only after repeat detection; retain it in the artifact for audit rather than deleting it.
- [Repeated body text is mistaken for a running header] → never mark a complete sentence as a header or footer merely because it repeats.

## Migration Plan

1. Add the normalizer and unit tests.
2. Reparse representative contract and statute PDFs to review normalized output.
3. Upon passing review, re-normalize and re-chunk the 16-document corpus without embeddings.

## Open Questions

- None for the initial conservative implementation; table reconstruction remains a later, separate improvement.
