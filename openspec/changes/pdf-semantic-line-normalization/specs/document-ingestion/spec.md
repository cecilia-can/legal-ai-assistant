## MODIFIED Requirements

### Requirement: Normalized document artifact

The system MUST produce a versioned normalized artifact containing page, text and provenance information for downstream structural chunking. Native-PDF normalization MUST distinguish visual line wrapping from semantic paragraph boundaries before the artifact is persisted.

#### Scenario: Store normalized pages

- **WHEN** extraction or OCR completes successfully
- **THEN** the normalized artifact contains a stable schema version, page numbers, page text and available block location or confidence metadata

#### Scenario: Normalize native-PDF visual wrapping

- **WHEN** a text-native PDF contains adjacent lines split only by visual page width
- **THEN** the artifact stores continuous logical paragraph text while retaining headings, provisions, lists, tables, and source locations as distinct structural content

#### Scenario: Preserve source provenance

- **WHEN** a paragraph, table or OCR block is normalized
- **THEN** its page or source locator is retained whenever the source format provides one

#### Scenario: Link the artifact to the Document record

- **WHEN** a normalized artifact is written
- **THEN** the Document record stores its stable artifact URI, normalized content hash, extraction method and parser/normalizer version

#### Scenario: Retain a repeated running header or footer

- **WHEN** native-PDF text is identified as a repeated page-edge header or footer
- **THEN** the normalized artifact retains the text with a `header` or `footer` layout role instead of deleting it
