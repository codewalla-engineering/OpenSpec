# Codewalla Custom Features

Features added to this fork (`codewalla-engineering/OpenSpec`) on top of upstream
[Fission-AI/openspec](https://github.com/Fission-AI/openspec). As of v1.4.0 the fork
tracks upstream `main` (the 2.x line: lifecycle hooks, worksets, checkpoints,
stores beta, skills-only install) with the Codewalla features below ported on top.
Earlier divergence was at merge-base `737518b` (versions 1.0.4 → 1.3.x).

## 1. PostHog Telemetry & Analytics (v1.1.0 → v1.4.0)

Mandatory usage analytics integrated throughout the CLI. Upstream's anonymous
telemetry (`telemetry.enabled` config, `noticeSeen`/`anonymousId`, env/CI opt-outs,
first-run notice, `edge.openspec.dev` endpoint) was removed during the sync — the
fork runs exactly one telemetry system.

- **Mandatory telemetry identity** — collected during interactive `openspec init`
  or `openspec update`, stored at `~/.config/openspec/telemetry-identity.json`
  (mode 0600, never committed). All commands except `init` and `update` exit with
  `telemetry_identity_required` when no identity is configured. CI runners must
  pre-provision the file or set `OPENSPEC_TELEMETRY_USER`.
- **PostHog client** — `posthog-node` with hard-coded project key/host, 1s request
  timeout, retries and remote config disabled, silent failure, `flushAt: 1` with
  awaited flush so events are not dropped on shutdown. Test-only escape hatch:
  `OPENSPEC_TELEMETRY_DISABLE=1` (not a user-facing opt-out).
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
- **Editor attribution** — `--editor` accepts `cursor`, `devin`, `claude`; the
  legacy `windsurf` value is accepted and normalized to canonical `devin`
  (Devin Desktop is the rebranded Windsurf). The `windsurf` tool id maps to
  `devin` everywhere else as well.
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
- Part of the default `core` profile:
  `propose → explore → modify → apply → update → sync → archive`
  (upstream's `update` workflow sits between `apply` and `sync`; `new`,
  `continue`, `ff`, `verify`, `bulk-archive`, `onboard` remain optional).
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

## 6. Plan Artifact + Validator

`plan.md` is a first-class spec-driven artifact (`apply.requires: [plan, tasks]`
in `openspec/schemas/spec-driven/schema.yaml`), and
`src/core/validation/plan-validator.ts` provides dedicated `plan.md` validation
wired into the `Validator` and workflow validation paths.

## 7. Rebrand, Packaging & Housekeeping

- Package is `@codewalla_india/openspec` at version `1.4.0`; pnpm-only (no
  `package-lock.json`; `pnpm-lock.yaml` is the lockfile). Repo URLs, feedback
  targets, and release workflows point at `codewalla-engineering/OpenSpec`.
- Windsurf `/opsx:apply` comprehension guardrail truncation fix (v1.3.1) —
  guardrail moved into `user-prompt-guidance.ts`/`comprehension-guidance.ts`
  shared partials to avoid per-tool template truncation.
- MCP/Jira integration guidance in workflow templates (Atlassian for propose/apply,
  Context7 library docs during apply).
- `docs-lab/` documentation tree updated for the fork: core profile lists
  `modify`, the 1.x→2.0 upgrade map includes `/opsx:modify`, README links the
  upgrade guide.

## Fork-Specific Telemetry Coverage Notes

Known gaps discovered during telemetry review (events emitted only on CLI code
paths that agent workflows may bypass):

- `change_archived` (and `spec_delta_applied`, `implementation_changed`) emit
  only from `ArchiveCommand` (`openspec archive`). Upstream's
  `openspec-archive-change` skill and `OPSX: Archive`/`OPSX: Bulk Archive`
  commands instruct agents to archive via manual `mv` — bypassing the CLI and
  all archive telemetry. This gap is accepted for now (see the change's design
  doc); the CLI path still emits the full event.
- `comprehension_attempt` pass events require `--record-comprehension-pass`,
  which is human-only enforced; agent-run invocations in `devin`/`cursor-agent`/`ci`
  environments are rejected with `comprehension_pass_must_be_human`, so pass
  recording depends on agent fallback behavior.
