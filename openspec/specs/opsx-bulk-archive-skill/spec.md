# opsx-bulk-archive-skill Specification

## Purpose
Defines how the bulk-archive skill loads current archive inputs for each change in a batch and applies project artifact rules when it syncs specs.
## Requirements
### Requirement: Load current archive inputs for a batch

The `/opsx:bulk-archive` skill SHALL request current archive operation inputs once for the selected planning root without changing its existing batch orchestration.

#### Scenario: Batch context and guidance are configured

- **WHEN** the skill has selected one or more changes from one planning root
- **THEN** it calls `openspec instructions archive --change "<selected-change>" --json` once for that root
- **AND** treats context as a required prompt-level instruction input and applies relevant project facts, conventions, and constraints across the batch
- **AND** treats operation guidance as optional additive advice, considers every entry, and follows entries that are applicable and compatible with the built-in batch workflow

#### Scenario: Batch operation inputs are absent

- **WHEN** archive instruction output omits context and operation guidance
- **THEN** the skill continues with its existing bulk archive behavior

#### Scenario: Batch archive instruction lookup fails

- **WHEN** `openspec instructions archive --change "<selected-change>" --json` exits non-zero or does not return valid archive-instruction JSON
- **THEN** the skill treats the lookup as optional and continues the batch with no context and no operation guidance
- **AND** does not report an error or stop the batch, so an older CLI that lacks the command still archives normally

#### Scenario: Context or guidance conflicts with batch behavior

- **WHEN** context or operation guidance conflicts with built-in conflict analysis, explicit user choices, resolved paths, or command contracts
- **THEN** the generated skill keeps required project context and advisory operation guidance separate from conflict analysis and CLI-derived values
- **AND** tells the agent to report context conflicts
- **AND** tells the agent to explain why conflicting or inapplicable operation guidance was not followed
- **AND** this change leaves existing CLI checks, resolved paths, and command contracts unchanged
- **AND** the template tells the agent not to infer skipped prompts, replacement paths, or command flags from either field
- **AND** the system does not represent that prompt-level precedence as an enforceable check

### Requirement: Handle Archive lifecycle checkpoints per change

The `/opsx:bulk-archive` skill and command SHALL act on optional `lifecycle` and `lifecycleError` fields of their single `openspec instructions archive --json` read for the selected root, applying them to every change in the batch around that change's `openspec archive` invocation. They SHALL NOT call `openspec lifecycle actions`. A failed lookup SHALL still never block the batch.

#### Scenario: Before actions configured

- **WHEN** the archive read includes `lifecycle.before`
- **THEN** the skill handles those actions once for each archived change, before invoking `openspec archive` for that change

#### Scenario: Completed actions configured

- **WHEN** the archive read includes `lifecycle.completed`
- **AND** a change's `openspec archive` invocation exits successfully
- **THEN** the skill handles those actions once for that change, whether or not its specs were synced
- **AND** does not run completed actions for a change whose CLI archive failed

#### Scenario: Invalid lifecycle config

- **WHEN** the archive read includes `lifecycleError`
- **THEN** the skill reports its `issues` and `fix` and stops the whole batch before any `openspec archive` invocation

### Requirement: Delegate each change's archive to the CLI

The `/opsx:bulk-archive` skill SHALL archive each confirmed change by invoking `openspec archive <name> --json --yes`, adding `--skip-specs` only for changes whose delta specs the batch resolution excludes from syncing. It SHALL NOT perform delta-to-main-spec merges, spec verification passes, or directory moves itself.

#### Scenario: Per-change CLI invocation

- **WHEN** the batch confirms one or more changes for archiving
- **THEN** the skill invokes `openspec archive <name> --json --yes` once per change, preserving the selected-root flags
- **AND** waits for each invocation to finish before starting the next change's archive
- **AND** never runs `mv` or any equivalent directory move on a change's `changeRoot`

#### Scenario: Conflict-resolved sync decisions map to CLI flags

- **WHEN** batch conflict resolution includes a change's delta specs for syncing
- **THEN** that change is archived without `--skip-specs`
- **AND** changes whose deltas are excluded are archived with `--skip-specs`
- **AND** the skill does not merge excluded deltas by any other means

#### Scenario: Discover specs inputs per change

- **WHEN** bulk archive assesses delta specs for a selected change
- **THEN** it uses that change's `artifactPaths.specs.existingOutputPaths` as the complete delta-spec input to decide the `--skip-specs` flag
- **AND** does not infer delta specs from other artifacts
- **AND** does not request `openspec instructions specs` for the archive, since no agent-driven merge occurs

#### Scenario: A change's CLI archive fails

- **WHEN** `openspec archive` exits non-zero or returns invalid JSON for one change
- **THEN** the skill records that change as Failed with the CLI's error
- **AND** continues processing the remaining confirmed changes
- **AND** does not fall back to manually moving that change's `changeRoot`

#### Scenario: Archive target collision reported by the CLI

- **WHEN** the CLI reports that a change's archive target already exists
- **THEN** the skill records that change as Failed with `Archive directory already exists`
- **AND** continues with the remaining changes

