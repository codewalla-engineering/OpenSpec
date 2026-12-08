---
name: openspec-archive-change
description: Archive a completed OpenSpec change in the experimental workflow. Use when the user wants to finalize and archive a change after implementation is complete. Also use when the user says "openspec archive" or "opsx archive".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
---

Archive a completed change in the experimental workflow.

**Store selection:** If the user names a store (a store is a standalone OpenSpec repo registered on this machine) or the work lives in one, run `openspec store list --json` to discover registered store ids, then pass `--store <id>` on the commands that read or write specs and changes (`new change`, `status`, `instructions`, `modify`, `quiz`, `lifecycle actions`, `list`, `show`, `validate`, `archive`, `doctor`, `context`, `schemas`, `view`). Once selected, treat `--store <id>` as sticky for the rest of the workflow. Every unscoped example of those commands below is shorthand: before running it, append the flag. For example, run `openspec status --change "<name>" --json --store "<id>"`, not the unscoped form shown below. Other commands do not take the flag. Hints printed by commands already carry the flag; keep it on follow-ups. Without a store, commands act on the nearest local `openspec/` root.

**Project check:** These steps expect a project that already uses OpenSpec. Before the first step that writes anything (`new change`, `archive`, `sync specs`, or authoring an artifact file), confirm the project has a root: run `openspec list --json` (with `--store <id>` when a store is selected, since the store is then the root) and read `root`. A root object means the project is set up. `"root": null` means it is not - there is no `openspec/` directory here, and a write such as `openspec new change` would create one as a side effect. The command also exits non-zero, which is that answer rather than a broken CLI, so read the JSON instead of retrying or working around it.

One `"root": null` is not about setup: when a `status` error message starts with `Declared in` or `Invalid store declaration in` and names this project's `openspec/config.yaml` (or `config.yml`), the project does use OpenSpec through a store it declares, which this machine cannot resolve (the store is not registered, or the `store:` line is malformed). Do not treat it as uninitialized and skip the branches below: stop before writing and show the user that error's `message` and `fix`.

Otherwise, with no root, what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, without the user naming OpenSpec, naming this skill, or invoking this skill by name. Stop using OpenSpec and answer the request normally, as you would with no OpenSpec installed. Do not ask them to set anything up and do not mention OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. Stop before writing and ask how to proceed: set this project up (`openspec init`), target a store they already have (`--store <id>`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not run `openspec init` until the user asks for it, do not hand-create `openspec/` files, and do not let a command create it.

**Input**: Optionally specify a change name. If omitted, check if it can be inferred from conversation context. If vague or ambiguous you MUST prompt for available changes.

**Steps**

1. **Select the change**

   If a name is provided, use it. Otherwise:
   - Infer from conversation context if the user mentioned a change
   - Auto-select if only one active change exists
   - If ambiguous, run `openspec list --json` to get available changes and ask the user to select one

   When prompting, show only active changes (not already archived).
   Include the schema used for each change if available.

   Always announce: "Using change: <name>" and how to override (e.g., `openspec-archive-change <other>`).

   **Load current archive inputs before the existing archive checks:**

   After resolving the selected change and planning root, run this once for the archive:
   ```bash
   openspec instructions archive --change "<name>" --json
   ```
   Keep the same selected-root flags on this command. This lookup is advisory and
   optional: a failed lookup must never block archiving.
   If it exits non-zero or returns invalid JSON — for example on an older CLI that
   does not support this command yet — continue the archive workflow with no
   context, no operation guidance, and no lifecycle actions.
   Do not report an error and do not stop.

   A successful response may omit every optional field. Treat `context` as a
   required prompt-level input: read and consider it, and apply relevant project
   facts, conventions, and constraints. Treat `operationGuidance` as optional
   additive advice: read and consider every entry, and follow entries that are
   applicable and compatible with the built-in archive workflow.

   Keep both fields separate from built-in steps, explicit user choices, resolved
   paths, CLI checks, and command contracts. If context conflicts with one of those
   controlling inputs, report the conflict and preserve the controlling value. If
   guidance is inapplicable or conflicts with a controlling input, do not follow it
   and explain why. Do not infer replacement paths, skipped prompts, or flags from
   either field, and do not copy their text verbatim into specs, change artifacts,
   or archive summaries unless the user separately asks for it. These are
   prompt-level behavior contracts, not enforceable checks.

   The response may also include `lifecycle` (`before`, `completed`,
   `handling`) or `lifecycleError`: project lifecycle actions for this archive.
   Older CLIs omit both. When both are absent, skip every lifecycle step below.

2. **Check artifact completion status**

   Run `openspec status --change "<name>" --json` to check artifact completion.

   Parse the JSON to understand:
   - `schemaName`: The workflow being used
   - `planningHome`, `changeRoot`, `artifactPaths`, and `actionContext`: path and scope context
   - `artifacts`: List of artifacts with their status (`done`, `skipped`, or other)

   **If any artifacts are neither `done` nor `skipped`** (skipped artifacts satisfy the requirement - the change declares skip_specs):
   - Display warning listing incomplete artifacts
   - Ask the user to confirm they want to proceed
   - Proceed if user confirms

3. **Check task completion status**

   Run `openspec list --json` with the same selected-root flags and find the
   entry in `changes` whose `name` exactly matches the selected change.
   Require exactly one match and nonnegative integer `totalTasks` and
   `completedTasks`, with `completedTasks <= totalTasks`. The CLI resolves
   the schema's tracked task files, including custom artifact names, output
   paths, and globs.
   Incomplete tasks = `totalTasks - completedTasks`.

   Do not infer task completion from artifact status or the absence of a
   top-level `tasks.md`. If the lookup fails, returns invalid JSON, omits or
   duplicates the selected change, or returns invalid counts, report the problem
   and stop before archiving.
   The CLI counts only `x`/`X` checkbox markers as complete;
   other markers, including unfamiliar ones, remain incomplete.

   **If incomplete tasks found:**
   - Display warning showing count of incomplete tasks
   - Ask the user to confirm they want to proceed
   - Proceed if user confirms

   **If `totalTasks` is zero:** Proceed without a task-related warning.

4. **Decide whether delta specs sync**

   Use `artifactPaths.specs.existingOutputPaths` from the status JSON in step 2
   as the only delta-spec source. If the `specs` entry is missing or
   `existingOutputPaths` is empty, the change has no delta specs: skip this
   prompt and archive without `--skip-specs`.

   **If delta specs exist**, ask the user:
   - "Sync now (recommended)" — archive with spec merging
   - "Archive without syncing" — archive with `--skip-specs`
   - "Cancel" — stop, do not archive

   Route on the answer:
   - "Cancel" — stop, do not archive
   - "Archive without syncing" — set `skipSpecs` for step 5
   - "Sync now" — proceed without `--skip-specs`
   - Anything else — ask again rather than archiving

   The CLI performs the actual spec merge, including all edge cases (new
   capabilities, modified/removed/renamed requirements, retirements, and
   validation). Do not pre-merge, pre-verify, or second-guess its result.

5. **Perform the archive via the CLI**

   If `lifecycleError` is present: report its `issues` and `fix`, and stop
   before invoking the archive. Archiving never reaches `lifecycle.completed`
   on a broken config.

   If `lifecycle.before` is present, handle it once following
   `lifecycle.handling`, whether or not the change has delta specs. If an
   action pauses, resume with the archive inputs already read in step 1.

   Run the archive command, keeping the same selected-root flags:

   ```bash
   openspec archive "<name>" --json --yes
   ```

   Add `--skip-specs` when the user chose "Archive without syncing":

   ```bash
   openspec archive "<name>" --json --yes --skip-specs
   ```

   The CLI owns archive-target naming, collision checks, spec merging, the
   directory move, and telemetry. Do not compute a target name or check for
   collisions yourself.

   - Require a zero exit status and valid JSON output. On non-zero exit or
     invalid JSON, report the error and stop. The CLI's error already names the
     cause (validation failure, archive target exists, unreadable change, and
     so on) — relay it rather than re-diagnosing.
   - On success, read `archivedAs`, `path`, `specsUpdated`, `totals`, and
     `warnings` from the JSON result.
   - If `lifecycle.completed` is present, handle it once following
     `lifecycle.handling`. The change now lives at its archive path.

   **Never move `changeRoot` yourself.** Do not run `mv`, `git mv`, or any
   equivalent directory move, and do not merge delta specs into main specs by
   hand — not as a fallback when the CLI fails, and not to "help" it. A manual
   move bypasses validation, spec merging, and telemetry
   (`change_archived` and its companion events), which is exactly what this
   workflow exists to prevent. If `openspec archive` cannot complete the
   archive, the correct outcome is a reported failure with `changeRoot` left
   in place.

6. **Display summary**

   Show archive completion summary built from the CLI result:
   - Change name and schema
   - Archive location (`archivedAs` / `path`)
   - Spec sync status (`specsUpdated`, or "sync skipped" when `--skip-specs` was passed, or "no delta specs")
   - Any `warnings` from the result, plus a note about incomplete artifacts/tasks if they were archived with warnings

**Output On Success**

```markdown
## Archive Complete

**Change:** <change-name>
**Schema:** <schema-name>
**Archived to:** <path from the CLI result>
**Specs:** <"Synced to main specs" when specsUpdated is true; "Sync skipped" when --skip-specs was passed; "No delta specs" otherwise>

<"All artifacts complete. All tasks complete." — or, if archived with warnings, list them instead (e.g. "Archived with 2 incomplete tasks")>
```

**Output On Error**

```markdown
## Archive Failed

**Change:** <change-name>

<the CLI's error message and fix, verbatim or lightly reformatted>

The change was not archived; `changeRoot` remains in place.
```

**Guardrails**
- Announce the selected change; prompt for selection when it is ambiguous
- Use artifact graph (openspec status --json) and list totals (openspec list --json) for completion checking
- Don't block archive on warnings - just inform and confirm
- Archive only through `openspec archive <name> --json --yes` (plus `--skip-specs` when the user declined syncing); never move `changeRoot` or merge specs manually
- On CLI failure or invalid JSON, report and stop — no manual-move fallback
- Show clear summary of what happened, sourced from the CLI's JSON result
- Apply relevant runtime context and report conflicts; operation guidance remains advisory
- Consider every guidance entry and explain any inapplicable or conflicting advice
- Existing CLI checks, resolved paths, prompts, and command contracts are unchanged
- Take lifecycle actions only from the step 1 archive-inputs read, never from `openspec lifecycle actions`. What an action does, including pausing for input, comes from its own `instructions`
