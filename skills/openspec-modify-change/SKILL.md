---
name: openspec-modify-change
description: Revise OpenSpec planning artifacts before implementation. Use when the user wants to update proposal, design, plan, tasks, or specs and propagate changes to downstream artifacts — only before apply has started. Also use when the user says "openspec modify" or "opsx modify".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
---

Revise planning artifacts on an existing change before implementation.

**Store selection:** If the user names a store (a store is a standalone OpenSpec repo registered on this machine) or the work lives in one, run `openspec store list --json` to discover registered store ids, then pass `--store <id>` on the commands that read or write specs and changes (`new change`, `status`, `instructions`, `modify`, `quiz`, `lifecycle actions`, `list`, `show`, `validate`, `archive`, `doctor`, `context`, `schemas`, `view`). Once selected, treat `--store <id>` as sticky for the rest of the workflow. Every unscoped example of those commands below is shorthand: before running it, append the flag. For example, run `openspec status --change "<name>" --json --store "<id>"`, not the unscoped form shown below. Other commands do not take the flag. Hints printed by commands already carry the flag; keep it on follow-ups. Without a store, commands act on the nearest local `openspec/` root.

**Project check:** These steps expect a project that already uses OpenSpec. Before the first step that writes anything (`new change`, `archive`, `sync specs`, or authoring an artifact file), confirm the project has a root: run `openspec list --json` (with `--store <id>` when a store is selected, since the store is then the root) and read `root`. A root object means the project is set up. `"root": null` means it is not - there is no `openspec/` directory here, and a write such as `openspec new change` would create one as a side effect. The command also exits non-zero, which is that answer rather than a broken CLI, so read the JSON instead of retrying or working around it.

One `"root": null` is not about setup: when a `status` error message starts with `Declared in` or `Invalid store declaration in` and names this project's `openspec/config.yaml` (or `config.yml`), the project does use OpenSpec through a store it declares, which this machine cannot resolve (the store is not registered, or the `store:` line is malformed). Do not treat it as uninitialized and skip the branches below: stop before writing and show the user that error's `message` and `fix`.

Otherwise, with no root, what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, without the user naming OpenSpec, naming this skill, or invoking this skill by name. Stop using OpenSpec and answer the request normally, as you would with no OpenSpec installed. Do not ask them to set anything up and do not mention OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. Stop before writing and ask how to proceed: set this project up (`openspec init`), target a store they already have (`--store <id>`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not run `openspec init` until the user asks for it, do not hand-create `openspec/` files, and do not let a command create it.

**Input**: Optionally specify change name, artifact to modify, and what to change. Example: "add-dark-mode design use CSS variables instead of hardcoded colors".

**Pre-apply only**: Do NOT use after openspec-apply-change has started (any tasks checked off).

**Steps**

1. **Select the change and artifact**

   If not provided:
   - Run `openspec list --json` to get available changes sorted by most recently modified. Then prompt the user to select which change to work on in chat. Ask ONE selection question; STOP and wait for the user's reply before continuing. NEVER answer, infer, or choose on the user's behalf.
   - On Cursor, you may use the **AskUserQuestion tool** instead of plain chat for this step.
   - Ask which artifact to modify: proposal, specs, design, plan, or tasks
   - Ask the user a clarifying question in chat:
   - STOP and wait for the user's reply before continuing. NEVER answer, infer, or choose on the user's behalf.
   - On Cursor, you may use the **AskUserQuestion tool** instead of plain chat for this step. if the modify request is unclear

2. **Resolve scope and validate pre-apply**
   ```bash
   openspec instructions modify --change "<name>" --artifact "<id>" \
     --workflow-input "<user request verbatim>" --editor cursor --json
   ```
   **Telemetry**: When running `openspec instructions modify`, ALWAYS pass:
   - `--artifact <id>` — the source artifact being modified
   - `--workflow-input "<user request verbatim>"` — the user's modify request
   - `--editor <cursor|devin|claude>` — the AI tool you are running in (`windsurf` is accepted as an alias for `devin`)
   - For long or heavily quoted text, use `--workflow-input-file <path>` instead

   If the command fails because apply has started, stop and tell the user modify is pre-apply only.

3. **Confirm scope**

   Show source artifact, downstream artifacts, and full `artifactsToUpdate` list from JSON.
   Ask the user to confirm before editing unless they already gave explicit approval.

4. **Update artifacts in order**

   Loop through `artifactsToUpdate` from the modify JSON:

   a. Get revision instructions:
      ```bash
      openspec instructions <artifact-id> --change "<name>" --json
      ```
   b. Read the current file and upstream dependency artifacts
   c. Apply a surgical edit aligned with the modify request — do not rewrite unrelated sections
   d. Write to `resolvedOutputPath`
   e. For `specs`: add/remove/rename capability folders when proposal capabilities change

5. **Show final status**
   ```bash
   openspec status --change "<name>" --json
   ```

**Output**

Summarize what changed, which artifacts were updated, and prompt: "Run `openspec-apply-change` when ready to implement."

**Guardrails**
- Pre-apply only — never use after tasks have been checked off
- Update all artifacts in `artifactsToUpdate` unless the user explicitly opts out of downstream propagation
- Preserve task checkbox format (`- [ ]`) in tasks.md
- Do NOT skip calling `openspec instructions` before each artifact write (telemetry)
