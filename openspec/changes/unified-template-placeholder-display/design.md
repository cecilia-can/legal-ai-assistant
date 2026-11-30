## Context

The PDF normalizer currently records underscore and geometry-derived placeholders as metadata, but leaves literal underscore runs in visible normalized text while removing geometry-derived lines. The result is semantically similar but visually inconsistent normalized pages and chunks.

## Goals / Non-Goals

**Goals:**

- Render every verified blank contract-template field as `[待填写]` in normalized text.
- Retain raw text, placeholder kind, and geometry for audit.
- Let chunking consume the normalized representation without an additional transformation.

**Non-Goals:**

- Infer missing field values or field labels not present in the source.
- Change original PDFs or make generic non-contract underscore usage a placeholder.
- Generate embeddings.

## Decisions

### Replace in normalization, not chunking

Normalization is the single producer of display and retrieval text. Replacing only during chunking would leave the normalized-artifact viewer inconsistent and give different consumers different representations.

### Use one visible token and keep structured provenance

Verified `underline`, `fill_line`, `ellipsis`, and `empty_table_cell` descriptors remain metadata. Their visible text becomes `[待填写]`; adjacent source labels remain readable. This avoids requiring models or users to interpret punctuation as a field while preserving evidence in `rawText` and `sourceBbox`.

### Limit underscore replacement to known contract templates

Only continuous underscore runs already recognized as placeholders in documents classified as contracts are replaced. Other PDFs and isolated underscore characters remain unchanged.

## Risks / Trade-offs

- [Placeholder token may make a clause longer] → use a short fixed token and cover chunk propagation with tests.
- [A source underscore sequence has non-template meaning] → restrict the behavior to classified contract templates and runs already matched by the placeholder detector.
- [Existing active chunk sets retain old text] → bump the chunk strategy version and reprocess/rechunk approved templates before embedding.

## Migration Plan

1. Update normalization and tests.
2. Bump the chunk strategy version.
3. Reprocess and rechunk the two approved templates.
4. Review previews; no embedding action is included.
