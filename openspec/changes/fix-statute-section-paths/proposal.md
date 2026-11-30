## Why

Judicial interpretations with a generic section heading such as `一、管辖` followed by parallel articles currently retain the prior article in the section path. This makes a sibling article appear to be a child of the preceding article and gives readers and retrieval components misleading structural context.

## What Changes

- Ensure a new article replaces, rather than nests beneath, the preceding article in a statute section path.
- Preserve actual higher-level headings such as chapters, sections, and generic numbered headings.
- Rechunk every existing document in the knowledge base, without changing normalized text or generating embeddings. New uploads use the corrected path builder automatically.

## Capabilities

### New Capabilities

- `statute-section-path-integrity`: Maintains correct parent-child and sibling relationships for statute-style chunk locators.

### Modified Capabilities

- None.

## Impact

- Affects legal-structure chunking in `lib/documents/chunking/` and active chunk-set metadata for every existing document.
- Does not affect original source files, normalized artifacts, or embeddings.
