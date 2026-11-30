## Why

A single 1,800-character ceiling keeps long case reasoning intact beyond the granularity that retrieval needs. The current corpus demonstrates both well-sized case sections and a 1,482-character reasoning section that combines distinct issues.

## What Changes

- Add category-specific soft targets and hard maximums while retaining semantic boundaries.
- Split only oversized structural units at sentence boundaries.
- Rechunk all active documents from existing normalized artifacts before embedding.

## Capabilities

### New Capabilities

- `category-specific-chunk-sizing`: Applies auditable category-specific size policies to legal retrieval chunks.

### Modified Capabilities

- `document-ingestion`: Chunk outputs vary by document category under a versioned policy.

## Impact

- Affects chunking, previews and active chunk sets; no source parsing, embeddings, or external service.
