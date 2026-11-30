## ADDED Requirements

### Requirement: Versioned category-aware chunk policy

The system MUST retain a versioned, category-aware chunk-size policy for downstream chunking without changing the source-normalization artifact.

#### Scenario: Change size policy

- **WHEN** a new category-aware chunk policy is used
- **THEN** existing normalized artifacts remain reusable and new chunk sets identify the new policy version
