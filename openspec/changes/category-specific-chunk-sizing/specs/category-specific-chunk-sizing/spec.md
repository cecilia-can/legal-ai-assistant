## ADDED Requirements

### Requirement: Category-specific semantic chunk limits

The system MUST preserve semantic category boundaries and MUST apply a versioned hard character maximum of 1,200 for statutes, 900 for cases, 1,000 for contracts, and 1,000 for general documents.

#### Scenario: Oversized case reasoning

- **WHEN** a case reasoning section exceeds 900 characters
- **THEN** the system splits it at sentence boundaries, retains its case-section locator and records fragment order

#### Scenario: Short structural unit

- **WHEN** a structural unit is within its category maximum
- **THEN** the system keeps the unit intact

#### Scenario: PDF visual-line headings within a contract clause

- **WHEN** PDF extraction marks wrapped visual lines as headings but they do not form a semantic clause or heading
- **THEN** the system keeps them with the current clause rather than indexing them as isolated chunks

### Requirement: Corpus-wide versioned rechunking

The system MUST create a new active chunk set from each existing normalized document when the chunk-size policy changes.

#### Scenario: Rechunk existing corpus

- **WHEN** the policy version is activated
- **THEN** all eligible documents receive the new policy version without reparsing originals or embedding chunks
