# codewalla-fork-parity Specification

## Purpose

Defines the durable contract that the Codewalla OpenSpec distribution keeps its custom product behavior, branding, and regression coverage intact when it adopts new upstream OpenSpec versions.

## Requirements

### Requirement: Codewalla custom feature parity
The Codewalla OpenSpec distribution SHALL continue to provide every feature listed in `docs/codewalla-custom-features.md`: identified PostHog telemetry, the comprehension quiz gate, the `/opsx:modify` workflow and `openspec modify`, the `openspec quiz` command, quiz scope across proposal/design/specs/plan/tasks, the plan validator, and Codewalla package branding.

#### Scenario: Fork commands remain available
- **WHEN** a user runs `openspec --help` after an upstream sync
- **THEN** `modify` and `quiz` appear alongside upstream commands including lifecycle and workset commands

#### Scenario: Fork workflows are generated
- **WHEN** a user runs `openspec init` or `openspec update` with the core profile
- **THEN** the generated skills and commands include `modify` along with the upstream workflows

#### Scenario: Plan artifact is validated
- **WHEN** a change contains a `plan.md`
- **THEN** `openspec validate` applies the plan validator to it

### Requirement: Single telemetry system
The product SHALL run exactly one telemetry system, the Codewalla identified PostHog telemetry, and SHALL NOT send events to upstream's telemetry endpoint or show upstream's first-run anonymous telemetry notice.

#### Scenario: No upstream telemetry traffic
- **WHEN** any command runs with an identity configured
- **THEN** events are sent only to the Codewalla PostHog project and none to `edge.openspec.dev`

#### Scenario: No first-run anonymous notice
- **WHEN** a user runs a command for the first time
- **THEN** no anonymous-telemetry opt-out notice is printed

### Requirement: Devin and legacy Windsurf tool continuity
The product SHALL treat `devin` as the canonical Devin Desktop tool identity while continuing to accept legacy `windsurf` input where compatibility is required.

#### Scenario: Devin workflows generated
- **WHEN** a user initializes or updates Devin Desktop integration
- **THEN** generated skills and commands use upstream's `devin` tool id and `.devin` paths

#### Scenario: Legacy Windsurf alias accepted
- **WHEN** a user or automation passes `windsurf` as the tool or editor value
- **THEN** the system accepts it as a legacy alias for Devin Desktop rather than rejecting it

### Requirement: Fork feature verification suite
The repository SHALL include automated tests covering each Codewalla custom feature so that future upstream syncs detect regressions.

#### Scenario: Parity tests run in CI
- **WHEN** the test suite runs
- **THEN** tests for telemetry events, comprehension gate, quiz recording, modify workflow, plan validation, branding, and Devin/Windsurf compatibility execute and pass
