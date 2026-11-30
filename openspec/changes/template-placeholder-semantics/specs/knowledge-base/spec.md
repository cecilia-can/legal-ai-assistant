## ADDED Requirements

### Requirement: Chunk completeness metadata
The system MUST retain an incomplete-template indicator and available field labels in chunk metadata so retrieval consumers can distinguish located clauses from filled contractual terms.

#### Scenario: Return a chunk from an incomplete contract template
- **WHEN** retrieval returns a chunk associated with an unfilled template field
- **THEN** the retrieval result includes its incomplete-template state and the available field label
