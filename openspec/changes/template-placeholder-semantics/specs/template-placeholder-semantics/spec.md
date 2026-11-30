## ADDED Requirements

### Requirement: Preserve unfilled contract-template fields as derived semantics
The system SHALL detect reliable unfilled-field signals in contract-template content during normalization, while retaining the extracted source text unchanged. Each detected signal MUST retain a source locator and MUST be marked as derived metadata rather than a source-provided term.

#### Scenario: Normalize an underline field in a contract template
- **WHEN** a contract-template block contains a repeated underline run that represents an unfilled value
- **THEN** the normalized artifact retains the original text and records an unfilled-field descriptor at the corresponding locator

#### Scenario: Normalize an ambiguous ellipsis
- **WHEN** an ellipsis does not occur in a detectable template-field position
- **THEN** the system does not classify it as an unfilled field

### Requirement: Propagate template completeness to retrieval chunks
The system SHALL attach template completeness metadata to every contract chunk that contains or is headed by a detected unfilled field. The chunk text MUST remain source-faithful and its section locator MUST remain available for citation.

#### Scenario: Chunk a blank liability clause
- **WHEN** a contract section headed “违约责任” contains an unfilled-field descriptor
- **THEN** its persisted chunk records that the template field is unfilled and retains the section heading and original clause text

### Requirement: Ground answers against incomplete template evidence
The RAG context builder SHALL expose the incomplete-template state for retrieved chunks, and the answer instruction MUST prohibit inferring a concrete amount, percentage, date, or liability term from an unfilled field.

#### Scenario: Locate an unfilled liability clause
- **WHEN** a user asks where the liability clause is and retrieval returns an unfilled “违约责任” chunk
- **THEN** the answer context identifies the clause location and marks its content as unfilled

#### Scenario: Ask for a value absent from a template
- **WHEN** a user asks for a concrete liability term whose retrieved template field is unfilled
- **THEN** the answer states that the template does not provide that term and does not invent one
