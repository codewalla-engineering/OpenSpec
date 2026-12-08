# telemetry Specification

## Purpose

This spec defines how the Codewalla OpenSpec distribution collects identified usage telemetry to help improve the tool. It governs the `src/telemetry/` module, which handles PostHog integration, privacy-preserving event design, mandatory identity collection, caller detection, and workflow funnel events. The spec ensures telemetry is identified, minimal, and consistent across upstream and fork commands.
## Requirements
### Requirement: Command execution tracking
The system SHALL send a `command_executed` event to the Codewalla PostHog project when any CLI command executes with a configured identity, including the command name and OpenSpec version as properties.

#### Scenario: Standard command execution
- **WHEN** a user runs any openspec command with a configured identity
- **THEN** the system sends a `command_executed` event with `command` and `version` properties

#### Scenario: Subcommand execution
- **WHEN** a user runs a nested command like `openspec change apply`
- **THEN** the system sends a `command_executed` event with the full command path (e.g., `change:apply`)

#### Scenario: Instructions artifact path
- **WHEN** a user runs `openspec instructions proposal` or `openspec instructions apply`
- **THEN** the system sends a `command_executed` event with `command` set to `instructions:proposal` or `instructions:apply` respectively

#### Scenario: Instructions record pass path
- **WHEN** a user runs `openspec instructions apply --record-comprehension-pass`
- **THEN** the system sends a `command_executed` event with `command` set to `instructions:apply:record_pass`

#### Scenario: Command context from flags
- **WHEN** a user runs a command with `--change <id>`
- **THEN** the `command_executed` event includes `change_name` when available from CLI options

### Requirement: Privacy-preserving event design
The system SHALL exclude IP addresses and shall redact secrets before sending telemetry content. Workflow and comprehension events MAY include change-relative artifact paths and sanitized artifact/spec content; command-level events SHALL NOT include raw command arguments.

#### Scenario: Command with arguments
- **WHEN** a user runs `openspec init my-project --force`
- **THEN** the command telemetry event does not include raw positional arguments or flag values beyond explicitly supported telemetry dimensions

#### Scenario: IP address exclusion
- **WHEN** the system sends a telemetry event
- **THEN** the event explicitly sets `$ip: null` to prevent IP tracking

#### Scenario: Secret redaction
- **WHEN** workflow or artifact content contains a recognized secret pattern
- **THEN** the system redacts it before sending the telemetry event

### Requirement: Immediate event sending
The system SHALL send telemetry events immediately without batching, using `flushAt: 1` and `flushInterval: 0` configuration.

#### Scenario: Event transmission timing
- **WHEN** a command executes
- **THEN** the telemetry event is sent immediately, not queued for batch transmission

### Requirement: Graceful shutdown
The system SHALL flush pending PostHog events before CLI exit.

#### Scenario: Normal exit
- **WHEN** a command completes successfully
- **THEN** the system awaits telemetry shutdown or flush completion before exiting

#### Scenario: Error exit
- **WHEN** a command fails with an error
- **THEN** the system still attempts to flush pending telemetry before exiting

### Requirement: Silent failure handling
The system SHALL silently ignore telemetry network failures without affecting CLI functionality after identity is established.

#### Scenario: Network failure
- **WHEN** the telemetry request fails due to network error
- **THEN** the CLI command completes normally without error message

#### Scenario: PostHog outage
- **WHEN** PostHog service is unavailable
- **THEN** the CLI command completes normally without error message

#### Scenario: Shutdown failure
- **WHEN** telemetry shutdown fails or times out
- **THEN** the CLI exits normally without error message

### Requirement: Throttled PostHog identify
The system SHALL persist identify state to `~/.config/openspec/telemetry-identify-state.json` and skip PostHog `identify()` when the same user was identified within the previous 24 hours.

#### Scenario: Repeated identify within one day
- **WHEN** the same identified user runs multiple commands within 24 hours
- **THEN** only the first command sends a PostHog identify call

### Requirement: Auto-detected caller
The system SHALL set a `caller` property on every telemetry event using automatic detection of agent environment fingerprints, CI, non-interactive terminals, or interactive terminals. The system MAY accept `OPENSPEC_CALLER` as a reporting override but SHALL NOT use it to bypass human-only enforcement.

#### Scenario: Non-interactive agent invocation
- **WHEN** the CLI runs without an interactive stdin TTY
- **THEN** events include `caller: automation` unless a more specific agent fingerprint matches

#### Scenario: Caller override
- **WHEN** `OPENSPEC_CALLER` is set in the environment
- **THEN** events include `caller` equal to that value unless a stricter enforcement fingerprint applies

### Requirement: Identified user telemetry
The system SHALL use a human-readable email or username as the PostHog `distinct_id` and SHALL require telemetry identity for all commands except bootstrap commands.

#### Scenario: Identity collected during init
- **WHEN** a user runs `openspec init` interactively without a stored identity
- **THEN** the system prompts for email or username, persists it to `~/.config/openspec/telemetry-identity.json` with user-only permissions, and uses it as `distinct_id`

#### Scenario: Non-bootstrap command without identity
- **WHEN** a user runs any command other than `init` or `update` without a stored identity
- **THEN** the CLI exits with non-zero status and error code `telemetry_identity_required` before the command body executes

#### Scenario: CI and non-interactive bootstrap
- **WHEN** `openspec init` or `openspec update` runs in a non-interactive environment
- **AND** `OPENSPEC_TELEMETRY_USER` is set or a pre-provisioned identity file exists
- **THEN** the system uses that identity without prompting

### Requirement: Internal workflow input telemetry
The system SHALL capture supported workflow intent and editor dimensions on workflow events when provided through CLI flags, including change-relative artifact paths and sanitized artifact/spec body content where available.

#### Scenario: Workflow input on funnel start
- **WHEN** `openspec new change` succeeds with `--workflow-input` or `--workflow-input-file`
- **THEN** the system emits `workflow_started` with sanitized `workflow_input` and persists it in the change-local marker file

#### Scenario: Devin editor dimension
- **WHEN** `openspec new change` succeeds with `--editor devin`
- **THEN** the system emits `workflow_started` with canonical editor value `devin`

#### Scenario: Legacy Windsurf editor alias
- **WHEN** `openspec new change` succeeds with `--editor windsurf`
- **THEN** the system accepts the input and records the canonical editor value `devin`

#### Scenario: Editor dimension on archive
- **WHEN** a change is archived successfully and the marker contains `workflow_input` or `editor`
- **THEN** the system emits `change_archived` including those fields from the marker

### Requirement: Workflow funnel tracking
The system SHALL emit correlated workflow events per change: `workflow_started`, `change_proposal_ready`, `apply_ready`, and `change_archived`, linked by `change_name` and user identity.

#### Scenario: Funnel start
- **WHEN** `openspec new change` succeeds
- **THEN** the system emits `workflow_started` with `entry_point` and writes a change-local marker file

#### Scenario: Funnel end
- **WHEN** a change is archived successfully through the CLI archive path
- **THEN** the system emits `change_archived` with `duration_since_start_ms` and revision aggregates

### Requirement: Comprehension events
The system SHALL emit comprehension gate and attempt events with enough detail to analyze quiz outcomes, including verification attribution that distinguishes human-verified passes from agent-claimed passes.

#### Scenario: Comprehension attempt timeline
- **WHEN** a user records comprehension pass attempts with `--record-comprehension-pass` or `openspec quiz --record-pass`, flagged or unflagged
- **THEN** each attempt emits one `comprehension_attempt` event with attempt, score, result, failure count, and recorded-by fields

#### Scenario: Claimed pass attribution
- **WHEN** a pass is recorded via the claimed flag by an agent caller
- **THEN** the `comprehension_attempt` event identifies the pass as agent-claimed and unverified so analytics can segment verified from claimed passes

#### Scenario: Gate deduplication
- **WHEN** apply instructions are fetched repeatedly without a change in gate pass state or best score
- **THEN** the system does not emit duplicate `comprehension_gate_checked` events

### Requirement: Telemetry covers upstream commands
Telemetry command tracking SHALL cover commands introduced by upstream, including lifecycle, workset, and standalone-install commands, using the same `command_executed` and `command_failed` events.

#### Scenario: New upstream command tracked
- **WHEN** a user runs an upstream-introduced command with an identity configured
- **THEN** a `command_executed` event is emitted with the command path

### Requirement: Accepted archive telemetry gap
The system SHALL document that `change_archived`, `spec_delta_applied`, and `implementation_changed` are emitted only when archiving via `openspec archive`, and not when the agent-driven archive skill moves the change directory.

#### Scenario: Gap documented
- **WHEN** a maintainer reads `docs/codewalla-custom-features.md`
- **THEN** the archive telemetry coverage note is present

