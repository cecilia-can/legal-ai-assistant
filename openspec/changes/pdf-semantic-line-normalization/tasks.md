## 1. Normalization

- [x] 1.1 Add a conservative native-PDF visual-line normalizer with provenance-preserving block merging.
- [x] 1.2 Integrate the normalizer into the native-PDF parse pipeline before template placeholder annotation.

## 2. Verification and migration

- [x] 2.1 Add tests for wrapped Chinese clauses and semantic boundaries.
- [x] 2.2 Re-normalize representative source documents and inspect their normalized output.
- [x] 2.3 Preserve repeated page-edge text as auditable header/footer blocks and exclude it from chunk construction.
- [x] 2.4 Re-normalize and re-chunk the 16-document corpus without embeddings after representative review passes.
