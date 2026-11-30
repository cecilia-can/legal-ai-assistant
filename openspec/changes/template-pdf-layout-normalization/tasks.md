## 1. PDF layout inspection

- [x] 1.1 Add a PDF.js operator-list inspection adapter and prove whether Node exposes usable path geometry for the contract fixture.
- [x] 1.2 Add normalized types for layout features, field bounds, and layout quality findings.

## 2. Layout-aware normalization

- [x] 2.1 Implement fill-line detection and suppress verified drawing artifacts from searchable contract text.
- [x] 2.2 Implement table-boundary and empty-cell detection where PDF geometry is available.
- [x] 2.3 Add fixture tests for clause fill lines, standalone artifacts, and empty table cells.

## 3. Review workflow

- [x] 3.1 Surface layout findings in normalized and chunk previews.
- [x] 3.2 Reprocess both contract templates, inspect representative pages, and run focused verification.
