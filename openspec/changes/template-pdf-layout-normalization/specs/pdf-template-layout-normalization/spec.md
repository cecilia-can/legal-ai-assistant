## ADDED Requirements

### Requirement: Extract graphical template layout
The system SHALL inspect contract-template PDF pages for graphical fill lines and table boundaries in addition to text-layer content. Each derived layout feature MUST retain page-relative source coordinates.

#### Scenario: Detect a horizontal fill line after a clause label
- **WHEN** a contract PDF page contains a horizontal rule adjacent to a clause label and contains no value text within that field area
- **THEN** normalization records an unfilled placeholder associated with the clause label and retains the field geometry

#### Scenario: Detect an empty table cell
- **WHEN** intersecting graphical rules form a table cell with no source text in its bounds
- **THEN** normalization records an unfilled table-cell placeholder with its cell bounds

### Requirement: Exclude verified drawing artifacts from retrieval text
The system MUST NOT include a text-layer punctuation artifact in normalized retrieval text when the artifact is verified to overlap a graphical fill line or a non-text layout feature.

#### Scenario: Text layer maps a fill line to an ellipsis
- **WHEN** a standalone ellipsis from the PDF text layer overlaps a detected graphical fill line
- **THEN** the raw extraction remains traceable while the normalized searchable content omits the artifact and records the line as an unfilled field

### Requirement: Report uncertain layout interpretation
The system MUST record a reviewable layout quality issue when it cannot reliably associate suspicious text-layer content with a field or table geometry.

#### Scenario: Ambiguous line geometry
- **WHEN** a suspicious punctuation run has no nearby label or cell boundary that supports a placeholder interpretation
- **THEN** normalization retains the raw extraction, does not create a placeholder, and records an actionable layout warning
