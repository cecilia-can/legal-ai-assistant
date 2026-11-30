## Why

Contract templates contain deliberate blanks, underline runs, and empty table cells. The current ingestion path preserves these as raw punctuation or whitespace, so retrieval can locate a clause but cannot reliably tell the answer generator that its concrete terms were never filled in.

## What Changes

- Detect unfilled template fields while normalizing contract documents without altering the source evidence.
- Carry an explicit incomplete-template state and field metadata through structural chunks and retrieval results.
- Present the state in RAG context and require answers to distinguish clause location from unavailable, unfilled terms.
- Add fixtures and evaluation coverage for clause-location and blank-field abstention behavior.

## Capabilities

### New Capabilities

- `template-placeholder-semantics`: Preserves and exposes unfilled contract-template fields throughout ingestion, retrieval, and answer grounding.

### Modified Capabilities

- `document-ingestion`: Contract-document normalization and chunk metadata gain template-placeholder semantics.
- `knowledge-base`: Retrieved chunk context includes evidence completeness information for answer generation.

## Impact

- Affects document normalization, legal structure chunking, retrieval result types, RAG context construction, and related tests.
- Does not introduce external services or change source PDFs; original extracted text remains available as evidence.
