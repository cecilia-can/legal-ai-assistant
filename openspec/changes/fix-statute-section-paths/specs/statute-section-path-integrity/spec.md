## ADDED Requirements

### Requirement: Parallel statute nodes retain parallel paths

The system MUST record a statute chunk's section path using only its true ancestors and MUST NOT retain a preceding sibling article, paragraph, or item as an ancestor.

#### Scenario: Parallel articles beneath a generic heading

- **WHEN** `一、管辖` is followed by `第一条` and later by `第十七条`
- **THEN** the later article path retains `一、管辖` but does not include the preceding first article

#### Scenario: Conventional statute hierarchy

- **WHEN** a new article follows another article in the same chapter and section
- **THEN** the new article path retains the chapter and section while replacing the preceding article

### Requirement: Chunk-set reuse preserves locator integrity

The system MUST reuse an active chunk set only when its persisted text, section paths, locators, page range, and ordering all match the newly generated chunks.

#### Scenario: A locator-only correction is generated

- **WHEN** normalized content and strategy version are unchanged but a generated chunk has a corrected section path or locator
- **THEN** the system MUST replace the persisted chunks instead of reporting the active chunk set as reusable
