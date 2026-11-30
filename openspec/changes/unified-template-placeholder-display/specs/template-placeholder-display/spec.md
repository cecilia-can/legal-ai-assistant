## ADDED Requirements

### Requirement: Uniform visible blank-field token

The system MUST represent every verified intentionally blank field in a contract-template normalized block as `[待填写]`, regardless of whether the source used literal underscore characters, ellipsis artifacts, graphical fill lines, or an empty table cell.

#### Scenario: Literal underscore field

- **WHEN** a classified contract template contains a continuous underscore run recognized as a placeholder
- **THEN** its normalized block text contains `[待填写]` and its raw source characters remain traceable in placeholder metadata or `rawText`

#### Scenario: Graphical fill line

- **WHEN** a classified contract template contains a fill line verified from PDF geometry
- **THEN** the normalized block text contains `[待填写]` at the field position and retains the field geometry

#### Scenario: Empty table cell

- **WHEN** a classified contract template contains a verified empty table cell
- **THEN** the associated normalized table text contains `[待填写]` while preserving the cell provenance

### Requirement: Consistent chunk representation

The system MUST create chunks directly from the uniform normalized field token and retain derived placeholder metadata in the chunk locator.

#### Scenario: Chunk a template clause with a blank field

- **WHEN** a normalized contract clause contains `[待填写]`
- **THEN** its chunk contains `[待填写]` and the locator includes the related placeholder descriptor
