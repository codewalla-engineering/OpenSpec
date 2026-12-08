---
name: openspec-apply-change
description: Implement tasks from an OpenSpec change. Use when the user wants to start implementing, continue implementation, or work through tasks. Also use when the user says "openspec apply", "opsx apply", or "openspec implement".
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
---

Implement tasks from an OpenSpec change.

**Store selection:** If the user names a store (a store is a standalone OpenSpec repo registered on this machine) or the work lives in one, run `openspec store list --json` to discover registered store ids, then pass `--store <id>` on the commands that read or write specs and changes (`new change`, `status`, `instructions`, `modify`, `quiz`, `lifecycle actions`, `list`, `show`, `validate`, `archive`, `doctor`, `context`, `schemas`, `view`). Once selected, treat `--store <id>` as sticky for the rest of the workflow. Every unscoped example of those commands below is shorthand: before running it, append the flag. For example, run `openspec status --change "<name>" --json --store "<id>"`, not the unscoped form shown below. Other commands do not take the flag. Hints printed by commands already carry the flag; keep it on follow-ups. Without a store, commands act on the nearest local `openspec/` root.

**Project check:** These steps expect a project that already uses OpenSpec. Before the first step that writes anything (`new change`, `archive`, `sync specs`, or authoring an artifact file), confirm the project has a root: run `openspec list --json` (with `--store <id>` when a store is selected, since the store is then the root) and read `root`. A root object means the project is set up. `"root": null` means it is not - there is no `openspec/` directory here, and a write such as `openspec new change` would create one as a side effect. The command also exits non-zero, which is that answer rather than a broken CLI, so read the JSON instead of retrying or working around it.

One `"root": null` is not about setup: when a `status` error message starts with `Declared in` or `Invalid store declaration in` and names this project's `openspec/config.yaml` (or `config.yml`), the project does use OpenSpec through a store it declares, which this machine cannot resolve (the store is not registered, or the `store:` line is malformed). Do not treat it as uninitialized and skip the branches below: stop before writing and show the user that error's `message` and `fix`.

Otherwise, with no root, what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, without the user naming OpenSpec, naming this skill, or invoking this skill by name. Stop using OpenSpec and answer the request normally, as you would with no OpenSpec installed. Do not ask them to set anything up and do not mention OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. Stop before writing and ask how to proceed: set this project up (`openspec init`), target a store they already have (`--store <id>`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not run `openspec init` until the user asks for it, do not hand-create `openspec/` files, and do not let a command create it.

**Input**: Optionally specify a change name (e.g., `openspec-apply-change add-auth`). If omitted, check if it can be inferred from conversation context. If vague or ambiguous you MUST prompt for available changes.

**Steps**

1. **Select the change**

   If a name is provided, use it. Otherwise:
   - Infer from conversation context if the user mentioned a change
   - Auto-select if only one active change exists
   - If ambiguous, Prompt the user to select a change:
   - Run `openspec list --json` to get available changes
   - Present the options clearly in chat (numbered or labeled)
   - Ask ONE selection question; STOP and wait for the user's reply before continuing. NEVER answer, infer, or choose on the user's behalf.
   - On Cursor, you may use the **AskUserQuestion tool** instead of plain chat for this step.

   Always announce: "Using change: <name>" and how to override (e.g., `openspec-apply-change <other>`).

2. **Check status to understand the schema**
   ```bash
   openspec status --change "<name>" --json
   ```
   Parse the JSON to understand:
   - `schemaName`: The workflow being used (e.g., "spec-driven")
   - `planningHome`, `changeRoot`, and `actionContext`: planning scope and edit constraints
   - Which artifact contains the tasks (typically "tasks" for spec-driven, check status for others)

3. **Get apply instructions**

   ```bash
   openspec instructions apply --change "<name>" --json
   ```

   This returns:
   - `contextFiles`: artifact ID -> array of concrete file paths (varies by schema - could be proposal/specs/design/tasks or spec/tests/implementation/docs)
   - Progress (total, complete, remaining)
   - Task list with status, source path, and source line
   - Dynamic instruction based on current state
   - Optional `context`: current required project instruction input from the selected root
   - Optional `operationGuidance`: current advisory guidance for apply
   - `missingArtifacts` (when present): required artifact ids with no output
   - `missingComprehension` (when present): the comprehension quiz gate is unsatisfied
   - Optional `comprehension` (`required`, `passed`, `thresholdPercent`, `questionCount`, `questionAllocation`, `optionsPerQuestion`): quiz gate state from the CLI
   - Optional `lifecycle` (`before`, `completed`, `handling`) or `lifecycleError`: project lifecycle actions for this run. Older CLIs omit both. When both are absent, skip every lifecycle step below.

   **Handle states:**
   - If `state: "blocked"` and `missingArtifacts`: show the missing artifacts and the recovery step from the CLI’s `instruction` field. Keep the selected store on any follow-up command.
   - If `state: "blocked"` and `missingComprehension`: proceed to step 4 (comprehension quiz) — do NOT implement
   - If `state: "blocked"` (otherwise): show the message and pause implementation. Skip lifecycle actions.
     - Follow the CLI instruction to create or repair the schema-configured tracking file from existing planning artifacts. Do not assume another artifact is ready or start implementation while blocked.
   - If `state: "all_done"`: report that all tracked tasks are complete and suggest review or verification as appropriate before archiving. Skip `lifecycle.before`. If `lifecycle.completed` is present, read every `contextFiles` path first, then handle it following `lifecycle.handling`. If `lifecycleError` is present, report it and finish.
   - If `state: "ready"`: proceed to step 5

   Treat `context` as a required prompt-level input. Read and consider it, and
   apply relevant project facts, conventions, and constraints while implementing.
   Treat `operationGuidance` as optional additive advice. Read and consider every
   entry, and follow entries that are applicable and compatible with the built-in
   workflow.

   Keep both fields separate from CLI-returned state, missing artifacts, tasks,
   progress, `contextFiles`, and the built-in `instruction`. They are not
   evidence of task completion, do not replace the built-in instruction, and do
   not permit bypassing a blocked state. If context conflicts with the built-in
   instruction, an explicit user choice, or a CLI-controlled value, report the
   conflict and preserve the controlling value. If guidance is inapplicable or
   conflicts with those controlling inputs, do not follow it and explain why.
   These are prompt-level behavior contracts, not enforceable checks.

3.5. **Enrich from Jira (if ticket key available)**

   Scan the change name, proposal.md, and design.md for a Jira issue key
   (pattern: one or more capital letters, a dash, one or more digits — e.g., CW-123, PROJ-456).

   If a ticket key is found, use the **Atlassian MCP**:

   **a. Fetch the issue**
   - Retrieve: summary, description, issue type, status, labels
   - Extract any "Acceptance Criteria" section from the description
   - Note the assignee and reporter

   **b. Walk the parent hierarchy**
   - If the issue has a parent (sub-task → story, or story → epic):
     - Fetch the parent ticket for business goal context
     - If parent has a parent (epic), fetch that too for initiative framing
     - Note the full path: Initiative → Epic → Story → Sub-task

   **c. Fetch recent comments**
   - Get comments, ordered by date
   - Look for scope reduction ("out of scope", "defer X"), changed approach,
     blocker resolutions, or QA/review feedback added after planning

   **d. Cross-check against tasks.md**
   - For each acceptance criterion in Jira: verify at least one task covers it
   - If an AC has no corresponding task → add it to the flagged list
   - For any comment that changed scope post-planning → note the discrepancy

   **Output:** Print a "Jira Context" section showing:
   - Ticket key + summary, type, status
   - Parent chain (if any)
   - ACs: covered ✓ / not covered ✗
   - Scope-change comments (if any, with date)
   - "Proceeding with implementation" or "⚠ Pausing — scope mismatch found, confirm before continuing"

   **If no ticket key found or Atlassian MCP unavailable:** Skip silently and continue.

4. **Comprehension quiz (required before implementation)**

   **STOP — the human developer answers every question.** NEVER answer, infer, or select answers on the user's behalf, and NEVER run `--record-comprehension-pass` until the user has answered every question. Ask one question, then end your turn and wait for their reply.

   After `openspec instructions apply --change "<name>" --json`, check comprehension status:

   - If `missingComprehension` is true OR `comprehension.required && !comprehension.passed`:
     - Do NOT edit application source code or mark task checkboxes yet
     - Read `contextFiles.proposal`, `contextFiles.design`, `contextFiles.specs`, `contextFiles.plan`, and `contextFiles.tasks` (or the `tasks` array in apply JSON)
     - Use `comprehension.questionCount` and `comprehension.questionAllocation` from the JSON

   **Generate questions**
   - Create exactly `comprehension.questionCount` multiple-choice questions
   - **Follow `comprehension.questionAllocation`** — generate the exact count per category (e.g. plan×4, specs×1); do not invent your own split
   - Each question maps to one artifact category:
     - **Proposal**: motivation, scope, or impact from `proposal.md`
     - **Design**: decisions, trade-offs, or approach from `design.md`
     - **Specs**: a `### Requirement:` or `#### Scenario:` from delta specs
     - **Plan**: code map, file targets, test plan, sequencing, or alignment with design from `plan.md`
     - **Tasks**: conceptual understanding of the implementation approach from pending (unchecked) tasks
   - Do NOT use completed tasks as question sources
   - Each question: **3 options** (`comprehension.optionsPerQuestion`, default 3) — 1 correct from source substance, 2 plausible distractors from other proposal/design/spec/plan/task substance in the change

   **Plan question quality**
   - Test code map, file targets, test plan, sequencing, or alignment with design
   - **Forbidden**: section numbers, verbatim headings, trivia answerable without reading plan substance

   **Task question quality**
   - Test scope, approach, dependencies, sequencing rationale, or alignment with proposal/design/plan
   - **Forbidden**: task numbers, checklist order, "which task says X verbatim", or answers identifiable only by task index or checkbox position
   - Good: "What is the primary file where quiz rules are centralized?" (answer from task substance)
   - Bad: "Which task number updates `comprehension-guidance.ts`?" or "What is the exact text of task 2.1?"

   **Present and grade**
   - Present each question in chat with labeled options (A/B/C/D or 1–4)
   - Ask ONE question at a time; after each, STOP and wait for the user's answer before the next question
   - NEVER select answers yourself, infer what the user would pick, or call `--record-comprehension-pass` until the user has answered every question
   - On Cursor, you may use the **AskUserQuestion tool** instead of plain chat for this step.
   - Grade: `score_percent = round(correct / question_count * 100)`
   - Pass when `score_percent >= comprehension.thresholdPercent` (default 80)
   - Show the grading table before recording: each question, the user's answer, the correct answer, and correct/incorrect — so the user can audit that grading was honest

   **On failure (score below threshold)**
   - Announce score and that a new quiz is required
   - Update `.comprehension-session.yaml` in the change dir with `used_sources` from this attempt
   - Generate a NEW question set using different proposal/design/spec/plan/task sources (avoid `used_sources`)
   - Retry until pass

   **On pass**
   ```bash
   openspec instructions apply --change "<name>" --record-comprehension-pass --score <score> --attempt <n> --question-count <count> --json
   ```
   - If the command is rejected with `comprehension_pass_must_be_human` (agent caller detected), re-run it with `--claimed` appended — this records the pass as agent-claimed (unverified), which still unblocks apply
   - Re-run `openspec instructions apply --change "<name>" --json`
   - Confirm `state` is `"ready"` and `comprehension.passed` is true before continuing

   **Output template**
   ```
   ## Applying: <change-name> — comprehension check

   plan×N, specs×N, design×N, proposal×N, tasks×N → <questionCount> questions (3 options each)

   Question 1/N: ...
   ...
   ✓ Comprehension passed (<score>%, attempt <n>)
   ```

   Then continue to step 5 (show progress) and implementation.

5. **Read context files**

   After comprehension is passed (or not required), read every file path listed under `contextFiles` from the apply instructions output.
   The files depend on the schema being used:
   - **spec-driven**: proposal, specs, design, plan, tasks
   - Other schemas: follow the contextFiles from CLI output

   Do not copy `context` or `operationGuidance` verbatim into implementation
   files or planning artifacts unless the user separately asks for that content.

   When ready to implement, once per start or resume and before any edits:
   - If `lifecycleError` is present: report its `issues` and `fix`, and stop before editing anything.
   - If `lifecycle.before` is present: handle it following `lifecycle.handling`.

6. **Show current progress**

   Display:
   - Schema being used
   - Progress: "N/M tasks complete"
   - Remaining tasks overview
   - Dynamic instruction from CLI

7. **Implement tasks (loop until done or blocked)**

   For each pending task:
   - Show which task is being worked on

   **Before implementing each task — library check:**

   If the task description references a specific library, framework, or package
   (e.g., "implement with Prisma", "add React Query cache", "use Drizzle ORM transactions",
   "migrate to Next.js App Router", "use tRPC v11 procedure"):

   1. Call `resolve-library-id` (Context7 MCP) with the library name to get its Context7 ID
   2. Call `query-docs` with the Context7 ID and the specific question from the task
      — e.g., "How to use transactions with Drizzle ORM 0.38?"
   3. Use the returned documentation to guide the implementation

   **When to trigger this check:**
   - Task mentions a package by name
   - Task uses version-specific language ("v5 API", "new hook syntax")
   - Task involves migration between library versions
   - The codebase's package.json shows a recently updated dependency relevant to the task

   **When to skip:**
   - Task is purely business logic (no library API involved)
   - You already fetched docs for this library in a previous task this session
     (reuse the earlier result, don't call again)

   **Cap:** Do not call Context7 more than 3 times per apply session.

   - Make the code changes required
   - Keep changes minimal and focused
   - Before editing, confirm the checkbox at the returned `sourcePath` and `line` still matches the task description; if it does not, rerun the apply instructions and use the refreshed location
   - Mark the task complete at its returned `sourcePath` and `line`: `- [ ]` → `- [x]`
   - Rerun the apply instructions and confirm that task is now done and progress changed
   - Continue to next task

   Ignore `lifecycle` and `lifecycleError` on these reruns. Lifecycle actions come only from the Step 3 read.

   **After editing artifacts:** run `openspec status --change "<name>" --json` so revision tracking records content changes.

   **Pause if:**
   - Task is unclear → ask for clarification
   - Implementation reveals a design issue → suggest updating artifacts
   - A task needs work beyond what the spec and tasks describe, or you are tempted to drop, narrow, defer, or accept exceptions to specified behavior to make it fit → surface the added scope and ask; do not absorb it silently
   - Error or blocker encountered → report and wait for guidance
   - User interrupts

8. **On completion or pause, show status**

   Display:
   - Tasks completed this session
   - Overall progress: "N/M tasks complete"
   - If all done (the latest apply response has `state: "all_done"` on tracked schemas, or implementation finished without pausing on schemas without task tracking): report completion and suggest review or verification as appropriate before archiving. Then, if `lifecycle.completed` from Step 3 is present, handle it once following `lifecycle.handling`. If `lifecycleError` is present, report it and finish.
   - If paused: explain why and wait for guidance. Do not handle `lifecycle.completed`.

**Output During Implementation**

```
## Implementing: <change-name> (schema: <schema-name>)

Working on task 3/7: <task description>
[...implementation happening...]
✓ Task complete

Working on task 4/7: <task description>
[...implementation happening...]
✓ Task complete
```

**Output On Completion**

```
## Implementation Complete

**Change:** <change-name>
**Schema:** <schema-name>
**Progress:** 7/7 tasks complete ✓

### Completed This Session
- [x] Task 1
- [x] Task 2
...

All tracked tasks are complete. Review or verify the change as appropriate
before archiving. Review the completed work, then ask to archive this change.
```

**Output On Pause (Issue Encountered)**

```
## Implementation Paused

**Change:** <change-name>
**Schema:** <schema-name>
**Progress:** 4/7 tasks complete

### Issue Encountered
<description of the issue>

**Options:**
1. <option 1>
2. <option 2>
3. Other approach

What would you like to do?
```

**Guardrails**
- Keep going through tasks until done or blocked
- Always read context files before starting (from the apply instructions output)
- If task is ambiguous, pause and ask before implementing
- If implementation reveals issues, pause and suggest artifact updates
- Keep code changes minimal and scoped to each task
- Update task checkbox immediately after completing each task
- Pause on errors, blockers, or unclear requirements - don't guess
- When a task needs work beyond what the spec describes, surface the added scope and pause - never silently narrow, defer, or simplify away specified behavior
- Only mark a task `- [x]` when its specified behavior is fully implemented, not when it is partially done or deferred
- Use contextFiles from CLI output, don't assume specific file names
- Use each task's sourcePath and line to update its exact checkbox
- Do not use context or operation guidance as proof that a task is complete
- Apply relevant project context; report conflicts with controlling workflow inputs
- Consider every guidance entry; explain any inapplicable or conflicting advice
- Do not copy runtime context or operation guidance into implementation files or planning artifacts
- Preserve CLI-controlled blocked/ready/all-done behavior and completion criteria
- Take lifecycle actions only from the Step 3 read, never from `openspec lifecycle actions`
- Handle `lifecycle.before` once before edits and `lifecycle.completed` once when Apply finishes implementing (`state: "all_done"` on tracked schemas, or after finishing without pausing on schemas without task tracking), never when blocked or paused
- What an action does, including pausing for input, comes from its own `instructions`
- NEVER implement code or mark tasks while `missingComprehension` is true
- NEVER skip the comprehension quiz when the apply JSON requires it
- NEVER answer comprehension quiz questions yourself — the human developer must answer every question
- NEVER fabricate or infer user answers; if the user does not know an answer, treat it as a failed attempt and re-quiz
- NEVER call `--record-comprehension-pass` until the user has answered every question
- On `comprehension_pass_must_be_human`, re-run the record command with `--claimed`; never ask the user to run it manually as the only path
- If the user asks to skip the quiz, refuse and explain they must pass or set comprehension.enabled: false in openspec/config.yaml
- Do NOT run Playwright or browser tests during apply. If the user explicitly asks to also "run tests", "verify UI", or "check in browser" in the same message, complete all tasks first, then invoke openspec-verify-change (or `openspec-verify-change`) to handle browser verification — do not do it inline during apply

**Fluid Workflow Integration**

This skill supports the "actions on a change" model:

- **Can be invoked anytime**: Before all artifacts are done (if tasks exist), after partial implementation, interleaved with other actions
- **Allows artifact updates**: If implementation reveals design issues, suggest updating artifacts - not phase-locked, work fluidly
