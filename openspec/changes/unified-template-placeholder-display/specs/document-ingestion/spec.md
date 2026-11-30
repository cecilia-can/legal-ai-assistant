## MODIFIED Requirements

### Requirement: Normalized document artifact

The system MUST produce a versioned normalized artifact containing page, text and provenance information for downstream structural chunking. For classified contract templates, verified intentionally blank fields MUST use a uniform visible `[待填写]` token while retaining source text and layout provenance separately.

#### Scenario: Store normalized pages

- **WHEN** extraction or OCR completes successfully
- **THEN** the normalized artifact contains a stable schema version, page numbers, page text and available block location or confidence metadata

#### Scenario: Preserve source provenance

- **WHEN** a paragraph, table or OCR block is normalized
- **THEN** its page or source locator is retained whenever the source format provides one

#### Scenario: Normalize a contract-template blank field

- **WHEN** contract-template normalization verifies an underscore run, graphical fill line, ellipsis artifact, or empty table cell as intentionally blank
- **THEN** normalized text displays `[待填写]` and retains raw source text and available field geometry separately

#### Scenario: Link the artifact to the Document record

- **WHEN** a normalized artifact is written
- **THEN** the Document record stores its stable artifact URI, normalized content hash, extraction method and parser/normalizer version
