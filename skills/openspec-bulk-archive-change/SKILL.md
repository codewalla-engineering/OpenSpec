---
name: openspec-bulk-archive-change
description: Archive multiple completed OpenSpec changes at once. Use when archiving several parallel changes. Also use for a plural archive request - "openspec bulk-archive", "opsx bulk-archive", "openspec archive all", or "openspec archive these changes".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
---

Archive multiple completed changes in a single operation.

This skill allows you to batch-archive changes, handling spec conflicts intelligently by checking the codebase to determine what's actually implemented. Each change is archived through the CLI's archive command, so validation, spec merging, and telemetry apply per change.

**Store selection:** If the user names a store (a store is a standalone OpenSpec repo registered on this machine) or the work lives in one, run `openspec store list --json` to discover registered store ids, then pass `--store <id>` on the commands that read or write specs and changes (`new change`, `status`, `instructions`, `modify`, `quiz`, `lifecycle actions`, `list`, `show`, `validate`, `archive`, `doctor`, `context`, `schemas`, `view`). Once selected, treat `--store <id>` as sticky for the rest of the workflow. Every unscoped example of those commands below is shorthand: before running it, append the flag. For example, run `openspec status --change "<name>" --json --store "<id>"`, not the unscoped form shown below. Other commands do not take the flag. Hints printed by commands already carry the flag; keep it on follow-ups. Without a store, commands act on the nearest local `openspec/` root.

**Project check:** These steps expect a project that already uses OpenSpec. Before the first step that writes anything (`new change`, `archive`, `sync specs`, or authoring an artifact file), confirm the project has a root: run `openspec list --json` (with `--store <id>` when a store is selected, since the store is then the root) and read `root`. A root object means the project is set up. `"root": null` means it is not - there is no `openspec/` directory here, and a write such as `openspec new change` would create one as a side effect. The command also exits non-zero, which is that answer rather than a broken CLI, so read the JSON instead of retrying or working around it.

One `"root": null` is not about setup: when a `status` error message starts with `Declared in` or `Invalid store declaration in` and names this project's `openspec/config.yaml` (or `config.yml`), the project does use OpenSpec through a store it declares, which this machine cannot resolve (the store is not registered, or the `store:` line is malformed). Do not treat it as uninitialized and skip the branches below: stop before writing and show the user that error's `message` and `fix`.

Otherwise, with no root, what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, without the user naming OpenSpec, naming this skill, or invoking this skill by name. Stop using OpenSpec and answer the request normally, as you would with no OpenSpec installed. Do not ask them to set anything up and do not mention OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. Stop before writing and ask how to proceed: set this project up (`openspec init`), target a store they already have (`--store <id>`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not run `openspec init` until the user asks for it, do not hand-create `openspec/` files, and do not let a command create it.

`<capability-path>` is the spec directory relative to `specs/` (for example, `user-auth` or `identity/user-auth`). Preserve the full path from each delta spec when resolving its main spec.

**Input**: None required (prompts for selection)

**Steps**

1. **Get active changes**

   Run `openspec list --json` to get all active changes.

   If no active changes exist, inform user and stop.

2. **Prompt for change selection**

   Ask the user to choose changes (multi-select):
   - Show each change name and task status from the list output
   - Include an option for "All changes"
   - Allow any number of selections (1+ works, 2+ is the typical use case)

   **IMPORTANT**: Do NOT auto-select. Always let the user choose.

   **Load current archive inputs once for the selected root before batch validation:**

   Choose one selected change from this root and run
   `openspec instructions archive --change "<selected-change>" --json` with the
   same selected-root flags. This lookup is advisory and optional: a failed lookup
   must never block the batch. If it fails or returns invalid JSON — for example
   on an older CLI that does not support this command yet — continue the batch
   with no context, no operation guidance, and no lifecycle actions. Do not
   report an error and do not stop.

   A valid response may omit `context` and `operationGuidance`. Treat
   `context` as a required prompt-level input across the batch: read and consider
   it, and apply relevant project facts, conventions, and constraints. Treat
   `operationGuidance` as optional additive advice: read and consider every
   entry, and follow entries that are applicable and compatible with the built-in
   batch workflow.

   Keep both fields separate from conflict analysis, explicit user choices,
   resolved paths, CLI checks, and command contracts. If context conflicts with one
   of those controlling inputs, report the conflict and preserve the controlling
   value. If guidance is inapplicable or conflicts with a controlling input, do not
   follow it and explain why. Do not infer skipped prompts, replacement paths, or
   flags from either field, and do not copy their text verbatim into specs, changes,
   or summaries. These are prompt-level behavior contracts, not enforceable checks.

   The response may also include `lifecycle` (`before`, `completed`,
   `handling`) or `lifecycleError`. They apply to every change in the batch.
   Older CLIs omit both. When both are absent, skip every lifecycle step below.

3. **Batch validation - gather status for all selected changes**

   Run `openspec list --json` once with the same selected-root flags for task
   progress. If the lookup fails, returns invalid JSON, or omits any selected
   change, contains a duplicate selected change, or returns invalid counts,
   report the problem and stop before archiving the batch.

   For each selected change, collect:

   a. **Artifact status** - Run `openspec status --change "<name>" --json`
      - Parse `schemaName`, `artifacts`, `planningHome`, `changeRoot`, `artifactPaths`, and `actionContext`
      - Note which artifacts are `done` vs other states

   b. **Task completion** - Find the `changes` entry from the list response whose `name` exactly matches this change
      - Require nonnegative integer `totalTasks` and `completedTasks`, with `completedTasks <= totalTasks`
      - Incomplete tasks = `totalTasks - completedTasks`
      - The CLI resolves the schema's tracked task files, including custom artifact names, output paths, and globs
      - Do not infer task completion from artifact status, an artifact id of `tasks`, or the absence of a top-level `tasks.md`
      - The CLI counts only `x`/`X` checkbox markers as complete; other markers remain incomplete
      - If `totalTasks` is zero, note as "No tasks"

   c. **Delta specs** - Check `artifactPaths.specs.existingOutputPaths` from status JSON
      - List which capability specs exist
      - For each, extract requirement names (lines matching `### Requirement: <name>`)
      - Treat this list as the only delta-spec source. If the `specs` entry is
        missing or the list is empty, that change needs no sync decision;
        do not infer deltas from unrelated artifacts.
      - Evaluate this independently for every change, including mixed-schema
        batches where some schemas have no `specs` artifact.
      - The CLI computes the archive target name itself; do not pre-compute or
        collision surfaces as that
        change's CLI failure in step 8.

4. **Detect spec conflicts**

   Build a map keyed by `<capability-path>`, the exact path relative to `specs/`:

   ```text
   identity/user-auth -> [change-a, change-b]  <- CONFLICT (2+ changes)
   billing/user-auth  -> [change-c]            <- OK (different full path)
   ```

   A conflict exists when 2+ selected changes have delta specs for the exact same `<capability-path>`.

5. **Resolve conflicts agentically into per-change sync decisions**

   **For each conflict**, investigate the codebase:

   a. **Read the delta specs** from each conflicting change to understand what each claims to add/modify

   b. **Search the codebase** for implementation evidence:
      - Look for code implementing requirements from each delta spec
      - Check for related files, functions, or tests

   c. **Determine resolution**:
      - If only one change is actually implemented -> that change syncs
      - If both implemented -> both sync; the CLI applies each change's merge in the order you archive them (older first, newer overwrites)
      - If neither implemented -> neither syncs; warn user

   d. **Record a sync decision per change** (not per delta):
      - `sync` — archive without `--skip-specs`
      - `skip` — archive with `--skip-specs`
      - Rationale (what was found in codebase)

      `--skip-specs` is all-or-nothing across a change's delta specs. If any of
      a change's delta specs is excluded from syncing, mark the whole change
      `skip` and report which deltas will not sync — do not attempt a partial
      merge. Non-conflicting delta specs of a skipped change are not synced;
      say so in the summary.

6. **Show consolidated status table**

   Display a table summarizing all changes:

   ```markdown
   | Change              | Artifacts | Tasks | Specs   | Conflicts | Sync | Status |
   |---------------------|-----------|-------|---------|-----------|------|--------|
   | schema-management   | Done      | 5/5   | 2 delta | None      | sync | Ready  |
   | project-config      | Done      | 3/3   | 1 delta | None      | sync | Ready  |
   | add-oauth           | Done      | 4/4   | 1 delta | identity/user-auth (!) | sync | Ready* |
   | add-jwt             | Done      | 4/4   | 1 delta | identity/user-auth (!) | skip | Ready* |
   | add-verify-skill    | 1 left    | 2/5   | None    | None      | sync | Warn   |
   ```

   For conflicts, show the resolution:
   ```text
   * Conflict resolution:
     - identity/user-auth spec: add-oauth syncs, add-jwt archives with --skip-specs (no JWT implementation found)
   ```

   For incomplete changes, show warnings:
   ```text
   Warnings:
   - add-verify-skill: 1 incomplete artifact, 3 incomplete tasks
   ```

7. **Confirm batch operation**

   Ask the user a single confirmation question:

   - "Archive N changes?" with options based on status
   - Options might include:
     - "Archive all N changes"
     - "Archive only N ready changes (skip incomplete)"
     - "Cancel"

   If there are incomplete changes, make clear they'll be archived with warnings.

   Route on the answer by intent, not by exact label — you wrote these labels,
   so match what the user picked rather than the wording above:
   - "Cancel" — stop, do not archive. Report that nothing was archived and skip the remaining steps.
   - The archive-everything option — proceed with every selected change
   - The ready-only option — proceed with only the changes the step 6 table marks `Ready` or `Ready*`, and record the rest as Skipped in step 8d. If a `Ready*` change's conflict partner is skipped, re-derive that conflict's resolution using only the changes being archived.
   - Anything else — ask again rather than archiving

8. **Archive each confirmed change via the CLI**

   If `lifecycleError` is present: report its `issues` and `fix`, and stop the whole batch before any `openspec archive` invocation. Archiving never reaches `lifecycle.completed` on a broken config.

   Process the confirmed changes in the determined order (respecting conflict resolution), one at a time: wait for each `openspec archive` invocation to finish before starting the next change's archive. For each change:

   a. **Lifecycle before**: if `lifecycle.before` is present, handle it once for this change following `lifecycle.handling`, before invoking `openspec archive`. If an action pauses, resume with the archive inputs already read in step 2.

   b. **Archive via the CLI**:

      ```bash
      openspec archive "<name>" --json --yes
      ```

      Add `--skip-specs` when the change's recorded sync decision is `skip`:

      ```bash
      openspec archive "<name>" --json --yes --skip-specs
      ```

      Keep the same selected-root flags on every invocation. Require a zero
      exit status and valid JSON per change; on non-zero exit or invalid JSON,
      record that change as Failed with the CLI's error and continue to the
      next change — do not stop the batch for one failure.

      - **Never move `changeRoot` yourself** and never merge delta specs by
        hand — not as a fallback when the CLI fails. A manual move bypasses
        validation, spec merging, and telemetry. A failed CLI archive leaves
        the change in place; that is the correct outcome.
      - The CLI owns archive-target naming and collision checks; a
        `Archive directory already exists` error is recorded as Failed for
        that change and the batch continues.

   c. **Lifecycle completed**: after a successful `openspec archive` for a
      change, if `lifecycle.completed` is present, handle it once for that
      change following `lifecycle.handling`, whether or not its specs were
      synced. Do not run completed actions for a change whose archive failed.

   d. **Track outcome** for each change:
      - Success: archived successfully (record `archivedAs`/`path` from the JSON result)
      - Failed: `openspec archive` error or invalid JSON (record the error)
      - Skipped: user chose not to archive (if applicable)
      - Sync skipped: for every change archived with `--skip-specs`, report
        `sync skipped` with the change and the recorded reason. This is
        distinct from skipping the archive.

9. **Display summary**

   Show final results:

   ```markdown
   ## Bulk Archive Complete

   Archived 3 changes:
   - schema-management-cli -> archive/2026-01-19-schema-management-cli/
   - project-config -> archive/2026-01-19-project-config/
   - add-oauth -> archive/2026-01-19-add-oauth/

   Skipped 1 change:
   - add-verify-skill (user chose not to archive incomplete)

   Spec sync summary:
   - 2 changes archived with spec sync
   - 1 change archived with sync skipped (add-jwt: no JWT implementation found; its identity/user-auth delta was not synced)
   - 1 conflict resolved (identity/user-auth: add-oauth syncs, add-jwt skips)
   ```

   If any failures:
   ```text
   Failed 1 change:
   - some-change: Archive directory already exists
   ```

**Conflict Resolution Examples**

Example 1: Only one implemented
```text
Conflict: <planningHome.root>/openspec/specs/auth/spec.md touched by [add-oauth, add-jwt]

Checking add-oauth:
- Delta adds "OAuth Provider Integration" requirement
- Searching codebase... found src/auth/oauth.ts implementing OAuth flow

Checking add-jwt:
- Delta adds "JWT Token Handling" requirement
- Searching codebase... no JWT implementation found

Resolution: add-oauth syncs; add-jwt archives with --skip-specs.
```

Example 2: Both implemented
```text
Conflict: <planningHome.root>/openspec/specs/api/spec.md touched by [add-rest-api, add-graphql]

Checking add-rest-api (created 2026-01-10):
- Delta adds "REST Endpoints" requirement
- Searching codebase... found src/api/rest.ts

Checking add-graphql (created 2026-01-15):
- Delta adds "GraphQL Schema" requirement
- Searching codebase... found src/api/graphql.ts

Resolution: Both implemented. Both sync; archive add-rest-api first,
then add-graphql (chronological order, newer takes precedence).
```

**Output On Success**

```markdown
## Bulk Archive Complete

Archived N changes:
- <change-1> -> archive/<target-name-1>/
- <change-2> -> archive/<target-name-2>/

Spec sync summary:
- N changes archived with spec sync
- No conflicts (or: M conflicts resolved)
```

**Output On Partial Success**

```markdown
## Bulk Archive Complete (partial)

Archived N changes:
- <change-1> -> archive/<target-name-1>/

Skipped M changes:
- <change-2> (user chose not to archive incomplete)

Failed K changes:
- <change-3>: Archive directory already exists
```

**Output When No Changes**

```markdown
## No Changes to Archive

No active changes found. Create a new change to get started.
```

**Guardrails**
- Allow any number of changes (1+ is fine, 2+ is the typical use case)
- Always prompt for selection, never auto-select
- Detect spec conflicts early and resolve by checking codebase
- When both changes are implemented, sync both and archive in chronological order
- Skip spec sync only when implementation is missing (warn user)
- Show clear per-change status before confirming
- Use single confirmation for entire batch
- Never archive after the user cancels the confirmation — a cancelled batch archives nothing
- Track and report all outcomes (success/skip/fail)
- Archive each change only through `openspec archive <name> --json --yes` (plus `--skip-specs` when its sync decision is `skip`); never move `changeRoot` or merge specs manually
- On a change's CLI failure or invalid JSON, record Failed and continue the batch — no manual-move fallback
- The CLI owns archive-target naming and collision checks; surface its errors per change
- Fetch archive inputs once per selected root before archiving
- A failed archive-inputs lookup never blocks the batch; it proceeds with no context, guidance, or lifecycle actions
- Changes without concrete `artifactPaths.specs.existingOutputPaths` have nothing to sync; archive them without `--skip-specs` unless the batch resolution explicitly marks them `skip`
- Apply relevant runtime context across the batch and report conflicts
- Operation guidance remains advisory; consider every entry and explain rejected advice
- Keep runtime inputs and conflict analysis separate from CLI-derived values
- Never copy runtime input text verbatim into output files
- Take lifecycle actions only from the step 2 archive-inputs read, never from `openspec lifecycle actions`. Handle `lifecycle.before` and `lifecycle.completed` once per archived change, bracketing that change's `openspec archive` invocation. What an action does, including pausing for input, comes from its own `instructions`
