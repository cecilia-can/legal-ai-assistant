## Context

Chunking currently uses category-specific boundaries but one shared 1,800-character maximum. Case reasoning sections can therefore become too broad for retrieval.

## Goals / Non-Goals

**Goals:** semantic-first, category-specific hard maximums; versioned rechunking without reparsing sources.

**Non-Goals:** embeddings, source alteration, or splitting below a natural semantic boundary.

## Decisions

- Apply hard limits: statute 1,200; case 900; contract 1,000; general 1,000 characters.
- Keep a whole semantic unit below its category maximum. Above it, split at sentence endings with a 80-character overlap only for case reasoning.
- Version the policy and regenerate every active set so the corpus uses one policy version before embedding.
- Ignore standalone contract page-number artifacts so they cannot become embeddings.

## Risks / Trade-offs

- [More chunks] → preserve locator, section path and fragment metadata.
- [Duplicate overlap] → apply only to oversized case reasoning.
