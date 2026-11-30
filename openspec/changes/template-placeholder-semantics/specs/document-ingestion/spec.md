## ADDED Requirements

### Requirement: Template placeholder normalization metadata
The system MUST preserve detectable unfilled template fields as normalized metadata without rewriting the original extracted evidence text.

#### Scenario: Preserve source text for an empty template field
- **WHEN** document normalization detects an empty contract-template field
- **THEN** the normalized text remains source-faithful and the field state is represented separately with its source locator
