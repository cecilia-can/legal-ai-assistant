## Context

The chunk structure builder tracks a `headingPath` as it encounters statute headings and articles. Generic headings such as `一、管辖` do not occupy the same fixed level as `编/章/节`; when a later article is processed, the previous article can remain in the path and be displayed as an ancestor.

## Goals / Non-Goals

**Goals:** Preserve true higher-level headings while replacing prior sibling articles, paragraphs, and items in the locator path.

**Non-Goals:** Change normalized text, infer new legal hierarchy from content, alter source files, or generate embeddings.

## Decisions

- Construct the next statute path from the current locator by removing the current node and all lower-level descendants before appending a new node of the same or higher semantic level.
- Retain non-statute generic headings as contextual ancestors instead of assigning them a fictitious statutory level.
- Test both conventional `章 > 节 > 条` hierarchy and `一、标题 > 并列条文` hierarchy.
- Treat a chunk set as reusable only if every persisted retrieval field (text, ordering, page range, section path, and locator) matches. Content-only comparison is insufficient for locator corrections.

## Risks / Trade-offs

- [Removing too much context] → only remove the current statutory node and descendants, while retaining unrelated generic heading ancestors.
- [Existing chunks keep stale metadata] → compare persisted locator metadata before reuse, then rechunk every existing document after the logic change.

## Migration Plan

1. Implement and test sibling replacement in the structure builder.
2. Rechunk every existing document in the knowledge base. Unchanged persisted chunks may be safely reused; no embeddings are generated.
3. Confirm representative statute and judicial-interpretation paths.
