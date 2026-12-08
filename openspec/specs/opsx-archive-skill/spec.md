# OPSX Archive Skill Spec

## Purpose

Define the expected behavior for the `/opsx:archive` skill, including readiness checks, spec sync prompting, archive execution, and user-facing output.
## Requirements
### Requirement: OPSX Archive Skill

The system SHALL provide an `/opsx:archive` skill that archives completed changes in the experimental workflow.

#### Scenario: Archive a change with all artifacts complete

- **WHEN** agent executes `/opsx:archive` with a change name
- **AND** all artifacts in the schema are complete
- **AND** all tasks are complete
- **THEN** the agent moves the change to `openspec/changes/archive/<target-name>/`
- **AND** displays success message with archived location

#### Scenario: Change selection prompt

- **WHEN** agent executes `/opsx:archive` without specifying a change
- **THEN** the agent infers the change from conversation context, or auto-selects it when only one active change exists
- **AND** when ambiguous, prompts user to select from available changes, showing only active changes (excludes archive/)
- **AND** announces which change was selected and how to override

### Requirement: Artifact Completion Check

The skill SHALL check artifact completion status using the artifact graph before archiving.

#### Scenario: Incomplete artifacts warning

- **WHEN** agent checks artifact status
- **AND** one or more artifacts have status other than `done`
- **THEN** display warning listing incomplete artifacts
- **AND** prompt user for confirmation to continue
- **AND** proceed if user confirms

#### Scenario: All artifacts complete

- **WHEN** agent checks artifact status
- **AND** all artifacts have status `done`
- **THEN** proceed without warning

### Requirement: Task Completion Check

The skill SHALL check the selected change's task completion using `totalTasks` and `completedTasks` from `openspec list --json`, with the same selected-root flags used for the rest of the workflow. It SHALL match the change by name and use the CLI's schema-aware task resolution in both single and bulk archive workflows.

#### Scenario: Incomplete tasks found

- **WHEN** the selected change has `totalTasks` greater than `completedTasks`
- **THEN** display warning showing count of incomplete tasks
- **AND** prompt user for confirmation to continue
- **AND** proceed if user confirms

#### Scenario: All tasks complete

- **WHEN** the selected change has equal `totalTasks` and `completedTasks`
- **THEN** proceed without task-related warning

#### Scenario: No tracked tasks

- **WHEN** the CLI reports `totalTasks` as zero for the selected change
- **THEN** proceed without task-related warning

#### Scenario: Custom task artifact or output path

- **WHEN** the schema tracks tasks under a custom artifact name, output path, or glob
- **THEN** use the CLI totals across the schema-resolved files
- **AND** do not infer completion from artifact existence, an artifact id of `tasks`, or the absence of a top-level `tasks.md`

#### Scenario: Task progress lookup unavailable

- **WHEN** the list command fails, returns invalid JSON, omits or duplicates a selected change, or reports invalid task counts
- **THEN** report the lookup problem and stop before syncing or archiving
- **AND** do not treat the missing progress as zero tasks

### Requirement: Spec Sync Prompt

The skill SHALL let the user decide whether delta specs are synced before archiving, and SHALL express that decision through `openspec archive` flags rather than performing the merge itself.

#### Scenario: Delta specs exist

- **WHEN** agent checks for delta specs
- **AND** `specs/` directory exists in the change with spec files
- **THEN** prompt the user whether to sync delta specs to main specs before archiving, with options to sync, archive without syncing, or cancel
- **AND** if user cancels, stop without archiving
- **AND** if user chooses to sync, invoke `openspec archive <name> --json --yes` without `--skip-specs` and let the CLI merge the delta specs
- **AND** if user chooses archive without syncing, invoke `openspec archive <name> --json --yes --skip-specs`
- **AND** archive only after the CLI reports success, or stop when the CLI reports failure

#### Scenario: Sync outcome owned by the CLI

- **WHEN** the user chooses to sync and the CLI archive merges delta specs
- **THEN** the skill does not perform, verify, or repair the spec merge itself
- **AND** a CLI merge failure or validation failure stops the archive and leaves the change in place
- **AND** the skill reports the CLI's error and does not fall back to a manual merge or move

#### Scenario: No delta specs

- **WHEN** agent checks for delta specs
- **AND** no `specs/` directory or no spec files exist
- **THEN** proceed to archive without a sync prompt

### Requirement: Archive Process

The skill SHALL archive a change by invoking `openspec archive` and SHALL NOT move `changeRoot` itself.

#### Scenario: Successful archive

- **WHEN** archiving a change
- **THEN** invoke `openspec archive <name> --json --yes` (adding `--skip-specs` only when the user chose not to sync)
- **AND** preserve the selected-root flags on the invocation
- **AND** report the archived location from the CLI's JSON result
- **AND** never run `mv`, `git mv`, or any equivalent directory move on `changeRoot`

#### Scenario: Archive already exists

- **WHEN** the CLI reports that the target archive directory already exists
- **THEN** surface the CLI's error and suggestion to rename the existing archive or the change
- **AND** do not attempt a manual move or write any main spec

#### Scenario: CLI archive unavailable or failing

- **WHEN** `openspec archive` exits non-zero or returns invalid JSON
- **THEN** report the error and stop
- **AND** do not fall back to manually moving `changeRoot`, so telemetry and validation are never bypassed silently

### Requirement: Skill Output

The skill SHALL provide clear feedback about the archive operation, sourced from the CLI result.

#### Scenario: Archive complete with sync

- **WHEN** `openspec archive` succeeds without `--skip-specs` and reports spec updates
- **THEN** display summary:
  - Specs synced (from the CLI's `specsUpdated`/warnings output)
  - Change archived to location (from the CLI's `path`/`archivedAs`)
  - Schema that was used

#### Scenario: Archive complete without sync

- **WHEN** `openspec archive --skip-specs` succeeds
- **THEN** display summary:
  - Note that specs were not synced
  - Change archived to location
  - Schema that was used

#### Scenario: Archive complete with warnings

- **WHEN** archive completes with incomplete artifacts or tasks
- **THEN** include the CLI's warnings and a note about what was incomplete
- **AND** suggest reviewing if the archive was intentional

### Requirement: Load current archive operation inputs

The `/opsx:archive` skill SHALL request current archive operation inputs after resolving the target change and selected planning root, while preserving its existing archive workflow.

#### Scenario: Archive context and guidance are configured

- **WHEN** the skill has selected a change
- **AND** current config contains project context and `operations.archive.guidance`
- **THEN** the skill calls `openspec instructions archive --change "<name>" --json` with the selected-root context
- **AND** treats context as a required prompt-level instruction input
- **AND** tells the agent to read it and apply relevant project facts, conventions, and constraints
- **AND** treats operation guidance as optional additive advice
- **AND** tells the agent to read and consider it and follow entries that are applicable and compatible with the built-in archive workflow

#### Scenario: Archive operation inputs are absent

- **WHEN** archive instruction output omits context and operation guidance
- **THEN** the skill continues with its existing archive workflow

#### Scenario: Archive instruction lookup fails

- **WHEN** `openspec instructions archive --change "<name>" --json` exits non-zero or does not return valid archive-instruction JSON
- **THEN** the skill treats the lookup as optional and continues the archive with no context and no operation guidance
- **AND** does not report an error or stop, so an older CLI that lacks the command still archives normally

#### Scenario: Archive context or guidance conflicts with the workflow

- **WHEN** returned context or operation guidance conflicts with a built-in archive step, explicit user choice, resolved path, or command contract
- **THEN** the generated skill keeps required project context and advisory operation guidance separate from built-in steps and CLI-derived values
- **AND** tells the agent to report context conflicts
- **AND** tells the agent to explain why conflicting or inapplicable operation guidance was not followed
- **AND** this change leaves existing CLI checks, resolved paths, and command contracts unchanged
- **AND** the template tells the agent not to infer replacement paths, skipped prompts, or command flags from either field
- **AND** the system does not represent that prompt-level precedence as an enforceable check

#### Scenario: Archive consumes runtime instructions without copying them

- **WHEN** the skill receives context or operation guidance
- **THEN** it does not copy those fields verbatim into specs, change artifacts, or archive summaries unless separately requested by the user

### Requirement: Preserve archive execution behavior

The `/opsx:archive` skill SHALL keep its change selection, artifact checks, task checks, sync decision prompt, confirmation behavior, and completion summary; archive execution itself is delegated to `openspec archive`.

#### Scenario: Runtime inputs are loaded

- **WHEN** archive instructions return configured inputs
- **THEN** change selection, readiness checks, and the sync prompt behave as before
- **AND** the only execution change is that the CLI performs validation, spec merge, the move, and telemetry

### Requirement: Handle Archive lifecycle checkpoints

The `/opsx:archive` skill and command SHALL act on optional `lifecycle` and `lifecycleError` fields of their existing `openspec instructions archive --json` read, bracketing the `openspec archive` invocation. They SHALL NOT call `openspec lifecycle actions`. A failed lookup SHALL still never block archiving.

#### Scenario: Before actions configured

- **WHEN** the archive read includes `lifecycle.before`
- **THEN** the skill handles those actions once, following `lifecycle.handling`, after the user chooses to proceed and the required preflight checks pass, before invoking `openspec archive`
- **AND** a change with no delta specs reaches the same actions without a sync prompt
- **AND** after a sync prompt, the skill resumes with the archive inputs it already read

#### Scenario: Completed actions configured

- **WHEN** the archive read includes `lifecycle.completed`
- **AND** `openspec archive` exits successfully
- **THEN** the skill handles those actions once, following `lifecycle.handling`
- **AND** does so whether specs were synced, sync was skipped, or the change had no delta specs
- **AND** does not run completed actions when the CLI archive fails

#### Scenario: Invalid lifecycle config

- **WHEN** the archive read includes `lifecycleError`
- **THEN** the skill reports its `issues` and `fix` and stops before invoking `openspec archive`

#### Scenario: Older CLI or failed lookup

- **WHEN** the archive read omits both fields, exits non-zero, or returns invalid JSON
- **THEN** the skill archives as before with no lifecycle actions

#### Scenario: Cancel or fail preflight

- **WHEN** the user cancels at the sync choice, a required preflight check fails, or `lifecycleError` is present
- **THEN** the skill skips both Archive checkpoints and never invokes `openspec archive`

