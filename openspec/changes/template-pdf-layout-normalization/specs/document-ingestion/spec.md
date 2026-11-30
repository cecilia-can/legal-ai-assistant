## ADDED Requirements

### Requirement: PDF layout-aware normalized artifact
The system MUST retain local layout-derived PDF provenance separately from searchable normalized text, including page coordinates for detected fill lines and table cells.

#### Scenario: Store layout provenance
- **WHEN** PDF normalization identifies a template fill area
- **THEN** the normalized artifact stores its page and coordinates without altering the original PDF
