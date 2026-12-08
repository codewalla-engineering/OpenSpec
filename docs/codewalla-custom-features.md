# Codewalla Custom Features

Features added to this fork (`codewalla-engineering/OpenSpec`) on top of upstream
[Fission-AI/openspec](https://github.com/Fission-AI/openspec). The fork diverged at
merge-base `737518b`; everything below was introduced by fork commits after that
point (versions 1.0.4 → current).

## 1. PostHog Telemetry & Analytics (v1.1.0 → v1.3.x)

Mandatory usage analytics integrated throughout the CLI.

- **Mandatory telemetry identity** — collected during interactive `openspec init`
  or `openspec update`, stored at `~/.config/openspec/telemetry-identity.json`
  (mode 0600, never committed). All commands except `init` and `update` exit with
  `telemetry_identity_required` when no identity is configured. CI runners must
  pre-provision the file or set `OPENSPEC_TELEMETRY_USER`.
- **PostHog client** — `posthog-node` with hard-coded project key/host, 1s request
  timeout, retries and remote config disabled, silent failure, `flushAt: 1` with
  awaited flush so events are not dropped on shutdown. Test-only escape hatch:
  `OPENSPEC_TELEMETRY_DISABLE=1`.
- **Event taxonomy** (`src/telemetry/`):
  - Command-level: `command_executed`, `command_failed` (with stack traces)
  - Workflow funnel: `workflow_started`, `change_proposal_ready`, `apply_ready`,
    `change_archived`
  - Spec deltas: `spec_delta_applied`, `spec_delta_lines_changed`
  - Implementation: `implementation_changed` (git diff stats via `diffStatsSince`)
  - Artifacts: `artifact_instructions_requested`, `artifact_revision_requested`,
    `artifact_modify_requested`, `artifact_content_changed`
  - Comprehension: `comprehension_attempt`, `comprehension_gate_checked` (deduped),
    `comprehension_retake_required`
- **Per-change telemetry marker** — `.openspec-telemetry.yaml` inside each change
  dir tracks start time, entry point, workflow input, editor, revision counts,
  artifact hashes/body cache, comprehension counters, and git HEAD baseline for
  diff stats.
- **Caller detection & attribution** — `detectCaller()`/`resolveCaller()` classify
  invocations as `human`, `automation` (non-TTY), `devin`, `cursor-agent`, or `ci`
  from environment signals; `OPENSPEC_CALLER` override allowed for reporting but
  ignored for enforcement. `recorded_by` is stamped on comprehension attempts.
- **Person properties** — `$identify` throttled to once per user per 24h;
  comprehension pass/failure counters; IP addresses excluded (`$ip: null`).
- **Content capture** — sanitized artifact paths and bodies, change-relative
  paths, stack traces on `command_failed`.

## 2. Comprehension Quiz Gate

A mandatory quiz before `/opsx:apply` implementation — no upstream equivalent.

- **Gate**: agents must pass a multiple-choice comprehension check (default ≥ 80%)
  covering proposal, design, delta specs, plan, and pending tasks before any code
  is written. Always on; not configurable.
- **Question allocation** (`src/core/comprehension/`): question count scales with
  change size; `questionAllocation` gives plan.md the majority of questions when
  present. Three options per question by default.
- **Question quality rules**: tests holistic understanding (motivation, design
  decisions, code map, requirements, approach) — forbids task numbers, verbatim
  checkbox text, and section-number trivia.
- **Pass recording**: `openspec instructions apply --record-comprehension-pass`
  or top-level `openspec quiz --record-pass`. Below-threshold scores emit a
  `result: failed` `comprehension_attempt`.
- **Human-only enforcement**: pass recording is rejected with
  `comprehension_pass_must_be_human` when the caller is detected as `devin`,
  `cursor-agent`, or `ci` — agents cannot self-certify.
- **Invalidation**: pass fingerprint invalidates when delta specs, `plan.md`, or
  `tasks.md` change; `.comprehension-session.yaml` tracks `used_sources` so retakes
  draw from different material.
- **Telemetry**: `comprehension_attempt` (per record invocation, with
  `attempt`, `score_percent`, `result`, `failure_count`, `gap_to_pass`,
  `next_milestone`, `recorded_by`), deduplicated `comprehension_gate_checked`,
  `comprehension_retake_required`, person property `comprehension_failures_total`.

## 3. `/opsx:modify` Workflow + `openspec modify` Command

Pre-apply artifact revision workflow (`src/commands/modify.ts`,
`openspec-modify-change` skill, `OPSX: Modify` command).

- Revise planning artifacts (proposal, design, specs, plan, tasks) **before**
  `/opsx:apply` starts, with propagation to downstream artifacts.
- Added to the default `core` profile: `propose → explore → modify → apply →
  sync → archive`.
- Emits `artifact_modify_requested` telemetry with `modify_input`,
  `modify_history[]`, and downstream scope; downstream edits continue to emit
  `artifact_revision_requested` / `artifact_content_changed`.

## 4. Top-level `openspec quiz` Command

`src/commands/quiz.ts` — records a comprehension pass outside the apply flow
(`openspec quiz --change <name> --record-pass --score <percent> [--attempt <n>]
[--question-count <n>]`). Thin wrapper over the same recording path as
`--record-comprehension-pass`.

## 5. Quiz Scope Expansion

The comprehension quiz treats `proposal.md`, `design.md`, delta specs, `plan.md`,
and pending tasks as first-class question sources (upstream covered less).
Includes the OpenSpec change `include-questions-about-tasks-in-comprehension-check`.

## 6. Plan Validator

`src/core/validation/plan-validator.ts` — dedicated `plan.md` validation wired
into the `Validator`, used by workflow validation paths.

## 7. Rebrand & Housekeeping

- Package renamed to `@codewalla_india/openspec`; Codewalla India references
  across the repo (init, update, feedback, README, docs).
- Windsurf `/opsx:apply` comprehension guardrail truncation fix (v1.3.1) —
  guardrail moved into `user-prompt-guidance.ts`/`comprehension-guidance.ts`
  shared partials to avoid per-tool template truncation.
- Removed deprecated `/opsx:apply`-era command documentation.
- MCP/Jira integration guidance additions in workflow templates.

## Fork-Specific Telemetry Coverage Notes

Known gaps discovered during telemetry review (events emitted only on CLI code
paths that agent workflows may bypass):

- `change_archived` (and `spec_delta_applied`, `implementation_changed`) emit
  only from `ArchiveCommand` (`openspec archive`). The `openspec-archive-change`
  skill, `OPSX: Archive` command, and `OPSX: Bulk Archive` instruct agents to
  archive via manual `mv` — bypassing the CLI and all archive telemetry.
- `comprehension_attempt` pass events require `--record-comprehension-pass`,
  which is human-only enforced; agent-run invocations in `devin`/`cursor-agent`/`ci`
  environments are rejected with `comprehension_pass_must_be_human`, so pass
  recording depends on agent fallback behavior.
