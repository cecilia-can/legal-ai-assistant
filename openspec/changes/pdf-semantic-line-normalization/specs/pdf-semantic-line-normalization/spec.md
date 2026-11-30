## ADDED Requirements

### Requirement: Semantic recovery of PDF visual wrapping

The system MUST recover logical paragraph text from adjacent native-PDF visual lines before persisting the normalized artifact, without treating visual page-width wrapping as a semantic paragraph boundary.

#### Scenario: Join a wrapped Chinese clause

- **WHEN** adjacent native-PDF lines are compatible continuations of one Chinese legal clause
- **THEN** the normalized block contains their continuous text without an inserted whitespace character

#### Scenario: Preserve a semantic boundary

- **WHEN** a line is a heading, legal provision, list item, table row, footer, page number, or completed sentence boundary
- **THEN** the normalizer preserves the boundary rather than joining it to an adjacent line

#### Scenario: Preserve provenance after joining

- **WHEN** multiple visual lines are joined into a logical block
- **THEN** the normalized block retains the source-page range and the start/end source location of the joined content

### Requirement: Repeated layout text is auditable but not retrievable

The system MUST retain confidently identified repeated running headers and footers in normalized PDF artifacts and MUST exclude these marked blocks from retrieval chunk construction. Page-number-only lines MAY be removed.

#### Scenario: A repeated running header is encountered

- **WHEN** a non-structural text line is identified as a repeated header at the page edge
- **THEN** the normalized artifact contains the line marked as `header`, while generated chunks omit it

#### Scenario: A repeated watermark overlaps body text

- **WHEN** a repeated page-layout label is overlaid within an otherwise meaningful body line
- **THEN** the artifact retains a `watermark` block for audit and the generated body text omits only the repeated watermark label

#### Scenario: A structural heading repeats in a table of contents

- **WHEN** a chapter or section title appears both in a table of contents and the document body
- **THEN** the title MUST remain structural content and MUST NOT be marked as a header or footer
