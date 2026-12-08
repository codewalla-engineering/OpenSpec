/**
 * Instructions Command
 *
 * Generates enriched instructions for creating artifacts or applying tasks.
 * Includes both artifact instructions and apply instructions.
 */

import type { Ora } from 'ora';
import path from 'path';
import * as fs from 'fs';
import {
  loadChangeContext,
  generateInstructions,
  formatChangeStatus,
  resolveSchema,
  resolveArtifactOutputs,
  type ArtifactInstructions,
  type ArtifactPathSummary,
} from '../../core/artifact-graph/index.js';
import { isSpecsArtifactPath } from '../../core/artifact-graph/outputs.js';
import { findUnreadDeltaFiles } from '../../utils/spec-discovery.js';
import {
  getChangeDir,
  resolveCurrentPlanningHomeSync,
  type PlanningHome,
} from '../../core/planning-home.js';
import {
  resolveRootForCommand,
  withStoreFlag,
  toPlanningHome,
  toRootOutput,
  isStoreSelectedRoot,
  type ResolvedOpenSpecRoot,
} from '../../core/root-selection.js';
import {
  assembleReferenceIndex,
  escapeEnvelopeAttribute,
  escapeEnvelopeTags,
  renderReferencedStoresBlock,
  renderReferencedStoresSection,
  sanitizeInline,
  type ReferenceIndexEntry,
} from '../../core/references.js';
import { readRegistrySnapshot } from '../../core/store/registry.js';
import { loadOperationLifecycle, type OperationLifecycleFields } from '../../core/lifecycle.js';
import {
  loadOperationInputs,
  readProjectConfig,
  type ProjectConfig,
} from '../../core/project-config.js';
import {
  checkComprehensionGate,
  ComprehensionPassError,
  computeSpecStats,
  recordComprehensionPass,
  resolveComprehensionConfig,
  type ArtifactPresence,
} from '../../core/comprehension/index.js';
import {
  maybeEmitProposalReady,
  maybeEmitApplyReady,
  trackArtifactInstructions,
  trackArtifactContentChanges,
  trackArtifactModifyRequested,
  incrementComprehensionAttempt,
  incrementComprehensionFailureCount,
  trackComprehensionAttempt,
  trackComprehensionGateChecked,
  trackComprehensionRetakeRequired,
  detectCaller,
} from '../../telemetry/index.js';
import {
  normalizeEditor,
  resolveWorkflowInputAsync,
} from '../../telemetry/input.js';
import {
  validateChangeExists,
  validateSchemaExists,
  type TaskItem,
  type ApplyInstructions,
  type ArchiveInstructions,
  type CreateInstructions,
} from './shared.js';
import { parseLocatedTaskLines, type ParsedTask } from '../../utils/task-progress.js';
import { METADATA_FILENAME } from '../../utils/change-metadata.js';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export interface InstructionsOptions {
  change?: string;
  schema?: string;
  store?: string;
  storePath?: string;
  json?: boolean;
}

export interface ApplyInstructionsOptions {
  change?: string;
  schema?: string;
  store?: string;
  storePath?: string;
  json?: boolean;
  recordComprehensionPass?: boolean;
  score?: number;
  attempt?: number;
  questionCount?: number;
  claimed?: boolean;
}

export interface ModifyInstructionsOptions extends InstructionsOptions {
  artifact?: string;
  workflowInput?: string;
  workflowInputFile?: string;
  editor?: string;
}

export interface ModifyInstructions {
  changeName: string;
  schemaName: string;
  sourceArtifact: string;
  modifyInput?: string;
  downstreamArtifacts: string[];
  artifactsToUpdate: string[];
  changeRoot: string;
  artifactPaths: Record<string, ArtifactPathSummary>;
  phase: 'pre_apply';
  instruction: string;
}

export type ArchiveInstructionsOptions = ApplyInstructionsOptions;

// -----------------------------------------------------------------------------
// Artifact Instructions Command
// -----------------------------------------------------------------------------

/**
 * Reads the resolved root's config once, assembles the referenced-store
 * index when references are declared, and resolves the config path for
 * fix text. Shared by both instruction surfaces.
 */
async function loadRootConfigContext(root: ResolvedOpenSpecRoot): Promise<{
  projectConfig: ProjectConfig | null;
  references: ReferenceIndexEntry[] | undefined;
}> {
  // readProjectConfig never throws: missing/unparseable configs are null.
  const projectConfig = readProjectConfig(root.path);

  // One registry read serves every relationship consumer in this
  // output so it never carries a torn snapshot.
  const snapshot = await readRegistrySnapshot();
  const registryEntries = snapshot.entries;

  const declared = projectConfig?.references ?? [];
  const index =
    declared.length > 0
      ? await assembleReferenceIndex({ references: declared, resolvedRoot: root, registryEntries })
      : [];

  // Omitted, not empty: an index emptied by self-reference omission must
  // look identical to an undeclared one in JSON.
  return {
    projectConfig,
    references: index.length > 0 ? index : undefined,
  };
}

export async function instructionsCommand(
  artifactId: string | undefined,
  options: InstructionsOptions
): Promise<void> {
  // Resolve (and banner) before the spinner starts so stderr stays readable.
  const root = await resolveRootForCommand(options, { json: options.json });
  if (!root) {
    return;
  }

  let spinner: Ora | undefined;
  if (!options.json) {
    const { default: ora } = await import('ora');
    spinner = ora('Generating instructions...').start();
  }

  try {
    const planningHome = toPlanningHome(root);
    const projectRoot = root.path;
    const changeName = await validateChangeExists(
      options.change,
      projectRoot,
      root.changesDir,
      { newChangeHint: withStoreFlag(root, 'openspec new change <name>') }
    );

    // Validate schema if explicitly provided
    if (options.schema) {
      validateSchemaExists(options.schema, projectRoot);
    }

    const { projectConfig, references } = await loadRootConfigContext(root);

    // loadChangeContext will auto-detect schema from metadata if not provided
    const context = loadChangeContext(projectRoot, changeName, options.schema, {
      changeDir: getChangeDir(planningHome, changeName),
      planningHome,
      projectConfig,
    });

    if (!artifactId) {
      spinner?.stop();
      const validIds = context.graph.getAllArtifacts().map((a) => a.id);
      throw new Error(
        `Missing required argument <artifact>. Valid artifacts:\n  ${validIds.join('\n  ')}`
      );
    }

    const artifact = context.graph.getArtifact(artifactId);

    if (!artifact) {
      spinner?.stop();
      const validIds = context.graph.getAllArtifacts().map((a) => a.id);
      throw new Error(
        `Artifact '${artifactId}' not found in schema '${context.schemaName}'. Valid artifacts:\n  ${validIds.join('\n  ')}`
      );
    }

    const instructions = generateInstructions(context, artifactId, projectRoot, {
      projectConfig,
      references,
    });
    const isBlocked = instructions.dependencies.some((d) => !d.done);

    const artifactOutputs = resolveArtifactOutputs(context.changeDir, artifact.generates);
    await trackArtifactInstructions({
      changeDir: context.changeDir,
      changeName,
      artifactId,
      artifactWasDone: artifactOutputs.length > 0,
      artifactPaths: artifactOutputs,
    });

    const contentContextFiles: Record<string, string[]> = {};
    for (const a of context.graph.getAllArtifacts()) {
      const outputs = resolveArtifactOutputs(context.changeDir, a.generates);
      if (outputs.length > 0) {
        contentContextFiles[a.id] = outputs;
      }
    }
    await trackArtifactContentChanges({
      changeDir: context.changeDir,
      changeName,
      contextFiles: contentContextFiles,
    });

    spinner?.stop();

    if (options.json) {
      console.log(JSON.stringify({ ...instructions, root: toRootOutput(root) }, null, 2));
      return;
    }

    printInstructionsText(instructions, isBlocked);
  } catch (error) {
    spinner?.stop();
    throw error;
  }
}

export function printInstructionsText(instructions: ArtifactInstructions, isBlocked: boolean): void {
  const {
    artifactId,
    changeName,
    schemaName,
    changeDir,
    resolvedOutputPath,
    description,
    instruction,
    context,
    rules,
    template,
    dependencies,
    unlocks,
  } = instructions;

  // Opening tag. The change name is a directory name read from disk, and the
  // read path rejects only separators and NUL - a quote in it would otherwise
  // close the attribute and forge siblings on this tag.
  console.log(
    `<artifact id="${escapeEnvelopeAttribute(artifactId)}"` +
      ` change="${escapeEnvelopeAttribute(changeName)}"` +
      ` schema="${escapeEnvelopeAttribute(schemaName)}">`
  );
  console.log();

  if (instructions.warnings) {
    for (const warning of instructions.warnings) {
      console.log('<warning>');
      console.log(escapeEnvelopeTags(warning));
      console.log('</warning>');
      console.log();
    }
  }

  // Artifacts skipped via skip_specs get no creation directive: emitting the
  // task/template anyway would prompt an agent to write spec files that
  // validate then rejects as conflicting with the marker.
  if (instructions.skipped) {
    console.log('<warning>');
    console.log(instructions.warning ?? 'This artifact is skipped (skip_specs is set in .openspec.yaml).');
    console.log('</warning>');
    console.log();
    console.log('</artifact>');
    return;
  }

  // Warning for blocked artifacts
  if (isBlocked) {
    const missing = dependencies.filter((d) => !d.done).map((d) => d.id);
    console.log('<warning>');
    console.log('This artifact has unmet dependencies. Complete them first or proceed with caution.');
    console.log(`Missing: ${missing.join(', ')}`);
    console.log('</warning>');
    console.log();
  }

  // Task directive
  console.log('<task>');
  console.log(
    `Create the ${escapeEnvelopeTags(artifactId)} artifact for change "${escapeEnvelopeTags(changeName)}".`
  );
  console.log(escapeEnvelopeTags(description));
  console.log('</task>');
  console.log();

  // Project context (AI constraint - do not include in output)
  if (context) {
    console.log('<project_context>');
    console.log('<!-- This is background information for you. Do NOT include this in your output. -->');
    console.log(escapeEnvelopeTags(context));
    console.log('</project_context>');
    console.log();
  }

  // Referenced-store index (read-only upstream context)
  if (instructions.references && instructions.references.length > 0) {
    console.log(renderReferencedStoresBlock(instructions.references));
    console.log();
  }

  // Rules (AI constraint - do not include in output)
  if (rules && rules.length > 0) {
    console.log('<rules>');
    console.log('<!-- These are constraints for you to follow. Do NOT include this in your output. -->');
    for (const rule of rules) {
      // Flattened so a newline cannot forge a sibling bullet, but never
      // truncated: these are instructions an agent has to follow in full.
      console.log(`- ${escapeEnvelopeTags(sanitizeInline(rule, Infinity))}`);
    }
    console.log('</rules>');
    console.log();
  }

  // Dependencies (files to read for context)
  if (dependencies.length > 0) {
    console.log('<dependencies>');
    console.log('Read the current contents of these files before creating this artifact (re-read them from disk even if you saw them earlier - they may have been edited):');
    console.log();
    for (const dep of dependencies) {
      // A dependency satisfied via skip_specs has no files by design: telling
      // the agent to read them (or calling them "done") would send it hunting
      // for spec files that must not exist.
      if (dep.skipped) {
        console.log(`<dependency id="${dep.id}" status="skipped">`);
        console.log(`  <description>Skipped: the change declares skip_specs, so this artifact has no files to read.</description>`);
        console.log('</dependency>');
        continue;
      }
      const status = dep.done ? 'done' : 'missing';
      const fullPath = path.join(changeDir, dep.path);
      console.log(`<dependency id="${dep.id}" status="${status}">`);
      console.log(`  <path>${fullPath}</path>`);
      console.log(`  <description>${escapeEnvelopeTags(dep.description)}</description>`);
      console.log('</dependency>');
    }
    console.log('</dependencies>');
    console.log();
  }

  // Output location
  console.log('<output>');
  console.log(`Write to: ${resolvedOutputPath}`);
  console.log('</output>');
  console.log();

  // Instruction (guidance)
  if (instruction) {
    console.log('<instruction>');
    console.log(escapeEnvelopeTags(instruction.trim()));
    console.log('</instruction>');
    console.log();
  }

  // Template
  console.log('<template>');
  console.log('<!-- Use this as the structure for your output file. Fill in the sections. -->');
  // Copied verbatim into the artifact file, so its `<!-- ... -->` comments and
  // `<placeholder>` markers must survive - only the envelope's own closing
  // tags are neutralized.
  console.log(escapeEnvelopeTags(template.trim()));
  console.log('</template>');
  console.log();

  // Success criteria placeholder
  console.log('<success_criteria>');
  console.log('<!-- To be defined in schema validation rules -->');
  console.log('</success_criteria>');
  console.log();

  // Unlocks
  if (unlocks.length > 0) {
    console.log('<unlocks>');
    console.log(`Completing this artifact enables: ${unlocks.join(', ')}`);
    console.log('</unlocks>');
    console.log();
  }

  // Closing tag
  console.log('</artifact>');
}

// -----------------------------------------------------------------------------
// Apply Instructions Command
// -----------------------------------------------------------------------------

interface LocatedTask extends ParsedTask {
  sourcePath: string;
  line: number;
}

/** Adds one-based source locations to parsed tasks without changing task parsing. */
function parseLocatedTasks(content: string, sourcePath: string): LocatedTask[] {
  return parseLocatedTaskLines(content).map((task) => ({ ...task, sourcePath }));
}

/**
 * Turns parsed task lines into the listed task items.
 *
 * A checkbox with no text after it is left out of the list: this is work for an
 * agent to act on and tick off, and a bare `- [ ]` gives it nothing to match.
 * It still counts toward progress, which is taken from every parsed line, so
 * this list can be shorter than the totals beside it but never disagrees with
 * `openspec list` or archive about how much work is left. An empty list is also
 * what puts apply in its "nothing to work on" state, so a file of nothing but
 * text-less checkboxes asks to be rewritten instead of being called done.
 */
function toTaskItems(parsed: LocatedTask[]): TaskItem[] {
  const tasks: TaskItem[] = [];

  for (const task of parsed) {
    if (task.description.length === 0) continue;
    tasks.push({
      id: `${tasks.length + 1}`,
      description: task.description,
      done: task.done,
      sourcePath: task.sourcePath,
      line: task.line,
    });
  }

  return tasks;
}

/**
 * The command that builds one artifact.
 *
 * Every earlier remedy here named the `openspec-continue-change` skill, which
 * the `core` profile never installs - the advice was a dead end for the default
 * install. The CLI verb exists on every profile and is what the skill runs.
 */
function describeArtifactRemedy(
  changeName: string,
  artifactId?: string,
  options: { many?: boolean } = {}
): string {
  const target = artifactId ?? '<artifact>';
  const verb = options.many ? 'Create each with' : 'Create it with';
  return (
    `${verb} \`openspec instructions ${target} --change ${changeName}\`` +
    ` (\`openspec status --change ${changeName}\` shows what is left).`
  );
}

/**
 * Finds the artifact a schema path is generated by, so a remedy can name it.
 */
function findArtifactIdFor(
  schema: { artifacts: { id: string; generates: string }[] },
  generates: string
): string | undefined {
  return schema.artifacts.find((artifact) => artifact.generates === generates)?.id;
}

/**
 * Everything still to build before apply can run, in build order.
 *
 * Apply blocks on the schema's `apply.requires` alone, so its own list stops at
 * the first hop: a change with only a proposal is told "Missing artifacts:
 * tasks" while the specs `tasks` depends on are missing too. An agent that
 * takes that literally writes the tracking file straight from the proposal and
 * skips the artifacts in between - the failure reported in #834 and #869.
 * Walking `requires` names the whole chain, the same set and order
 * `openspec status` already prints, without changing what apply blocks on.
 */
function collectMissingPrerequisites(input: {
  requiredArtifactIds: string[];
  schema: { artifacts: { id: string; requires: string[] }[] };
  buildOrder: string[];
  completed: Set<string>;
}): string[] {
  const { requiredArtifactIds, schema, buildOrder, completed } = input;
  const byId = new Map(schema.artifacts.map((artifact) => [artifact.id, artifact]));
  const missing = new Set<string>();
  const queue = [...requiredArtifactIds];
  const seen = new Set<string>(queue);

  while (queue.length > 0) {
    const id = queue.shift() as string;
    const artifact = byId.get(id);
    if (!artifact) continue;
    if (!completed.has(id)) missing.add(id);
    for (const dependency of artifact.requires) {
      if (seen.has(dependency)) continue;
      seen.add(dependency);
      queue.push(dependency);
    }
  }

  const order = new Map(buildOrder.map((id, index) => [id, index]));
  return [...missing].sort(
    (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)
  );
}

/**
 * Warnings apply reports alongside its instruction.
 *
 * Apply gates on the schema's `apply.requires` only, so a change whose tasks
 * file was written ahead of its specs reads as ready even though no delta spec
 * exists - the state `openspec validate` rejects. Blocking here would be a
 * policy change; naming the gap is not, and it is what keeps apply from being
 * the one surface that green-lights a change every other surface flags.
 *
 * Only reported once apply is past its own gate: for a change that has not
 * reached tasks yet, the missing specs are the next step rather than a warning.
 * Schemas that declare no spec-producing artifact carry `skip_specs` from
 * creation, so this never fires on them.
 *
 * A delta file the merge path never reads (specs/<capability>.md, a note
 * beside spec.md) still satisfies the specs glob, so it reads as written here
 * while validate rejects it and archive would drop it. Each one is named.
 */
async function collectApplyWarnings(input: {
  state: ApplyInstructions['state'];
  schema: { artifacts: { id: string; generates: string }[] };
  changeDir: string;
  changeName: string;
  skippedArtifacts?: Set<string>;
}): Promise<string[]> {
  const { state, schema, changeDir, changeName, skippedArtifacts } = input;
  if (state === 'blocked') return [];

  const specArtifacts = schema.artifacts.filter((artifact) =>
    isSpecsArtifactPath(artifact.generates)
  );
  if (specArtifacts.length === 0) return [];
  if (specArtifacts.some((artifact) => skippedArtifacts?.has(artifact.id))) return [];
  const warnings = (await findUnreadDeltaFiles(path.join(changeDir, 'specs'))).map(
    (file) =>
      `specs/${file.path} is not a capability's spec.md, so \`openspec validate ${changeName}\` rejects it and archive never merges it. ` +
      `Move its requirements into specs/${file.expected}.`
  );
  const hasDeltas = specArtifacts.some(
    (artifact) => resolveArtifactOutputs(changeDir, artifact.generates).length > 0
  );
  if (hasDeltas) return warnings;

  const metadataPath = path.join(changeDir, METADATA_FILENAME);
  // The command names the artifact this schema actually declares, never the
  // literal `specs`. A schema whose spec-producing artifact is `contracts` was
  // told to run `openspec instructions specs`, an artifact it does not have,
  // so the warning dead-ended at the exact step meant to resolve it. With more
  // than one such artifact there is no single right answer, so the id becomes
  // a placeholder rather than a guess.
  const specTarget = specArtifacts.length === 1 ? specArtifacts[0].id : '<artifact-id>';
  return [
    ...warnings,
    `This change has no delta specs and does not declare \`skip_specs: true\`, so \`openspec validate ${changeName}\` fails on it. ` +
      `Write the delta specs before implementing (\`openspec instructions ${specTarget} --change ${changeName}\`), ` +
      `or add \`skip_specs: true\` to ${metadataPath} if this change really changes no specified behavior.`,
  ];
}

function buildArtifactPresence(contextFiles: Record<string, string[]>, pendingTaskCount: number): ArtifactPresence {
  return {
    hasPlan: (contextFiles.plan?.length ?? 0) > 0,
    hasProposal: (contextFiles.proposal?.length ?? 0) > 0,
    hasDesign: (contextFiles.design?.length ?? 0) > 0,
    hasSpecs: (contextFiles.specs?.length ?? 0) > 0,
    hasTasks: pendingTaskCount > 0 || (contextFiles.tasks?.length ?? 0) > 0,
  };
}

function resolvePlanPath(contextFiles: Record<string, string[]>, changeDir: string): string | null {
  if (contextFiles.plan?.[0]) {
    return contextFiles.plan[0];
  }
  const fallback = path.join(changeDir, 'plan.md');
  return fs.existsSync(fallback) ? fallback : null;
}

function resolveComprehensionQuestionCount(
  optionCount: number | undefined,
  specPaths: string[],
  projectConfig: ProjectConfig | null | undefined,
  pendingTaskCount: number,
  artifactPresence: ArtifactPresence
): number {
  if (optionCount !== undefined && optionCount > 0) {
    return optionCount;
  }
  const config = resolveComprehensionConfig(projectConfig);
  return computeSpecStats(specPaths, config, pendingTaskCount, artifactPresence).questionCount;
}

async function emitComprehensionAttemptAfterPass(params: {
  changeDir: string;
  changeName: string;
  attempt: number;
  failureCountBefore: number;
  scorePercent: number;
  thresholdPercent: number;
  questionCount: number;
  contextFiles: Record<string, string[]>;
  applyReadyEmitted: boolean;
  verified?: boolean;
}): Promise<void> {
  await trackComprehensionAttempt({
    changeDir: params.changeDir,
    changeName: params.changeName,
    attempt: params.attempt,
    scorePercent: params.scorePercent,
    thresholdPercent: params.thresholdPercent,
    questionCount: params.questionCount,
    passed: true,
    failureCountBefore: params.failureCountBefore,
    nextMilestone: params.applyReadyEmitted ? 'apply_ready' : undefined,
    verified: params.verified,
    contextFiles: params.contextFiles,
  });
}

export interface GenerateApplyInstructionsOptions {
  planningHome?: PlanningHome;
  references?: ReferenceIndexEntry[];
  projectConfig?: ProjectConfig | null;
}

/**
 * Generates apply instructions for implementing tasks from a change.
 * Schema-aware: reads apply phase configuration from schema to determine
 * required artifacts, tracking file, and instruction.
 */
export async function generateApplyInstructions(
  projectRoot: string,
  changeName: string,
  schemaName?: string,
  options: GenerateApplyInstructionsOptions = {}
): Promise<ApplyInstructions> {
  const planningHome =
    options.planningHome ?? resolveCurrentPlanningHomeSync({ startPath: projectRoot });
  const references = options.references;
  // loadChangeContext will auto-detect schema from metadata if not provided
  const context = loadChangeContext(projectRoot, changeName, schemaName, {
    changeDir: getChangeDir(planningHome, changeName),
    planningHome,
    projectConfig: options.projectConfig,
  });
  const changeDir = context.changeDir;

  // Get the full schema to access the apply phase configuration
  const schema = resolveSchema(context.schemaName, projectRoot);
  const applyConfig = schema.apply;

  // Determine required artifacts and tracking file from schema
  // Fallback: if no apply block, require all artifacts
  const requiredArtifactIds = applyConfig?.requires ?? schema.artifacts.map((a) => a.id);
  const tracksFile = applyConfig?.tracks ?? null;
  const schemaInstruction = applyConfig?.instruction ?? null;
  const operationInputs = loadOperationInputs(options.projectConfig ?? null, 'apply');

  // Check which required artifacts are missing. Artifacts the change skips
  // via skip_specs count as present - their files must not exist, and
  // status already reports them complete, so apply cannot block on them.
  const missingArtifacts: string[] = [];
  for (const artifactId of requiredArtifactIds) {
    if (context.skippedArtifacts?.has(artifactId)) {
      continue;
    }
    const artifact = schema.artifacts.find((a) => a.id === artifactId);
    if (artifact && resolveArtifactOutputs(changeDir, artifact.generates).length === 0) {
      missingArtifacts.push(artifactId);
    }
  }

  // Everything still to build, not just the first hop apply blocks on.
  const missingPrerequisites = collectMissingPrerequisites({
    requiredArtifactIds: [...requiredArtifactIds],
    schema,
    buildOrder: context.graph.getBuildOrder(),
    completed: context.completed,
  });

  // Build context files from all existing artifacts in schema
  const contextFiles: Record<string, string[]> = {};
  for (const artifact of schema.artifacts) {
    const outputs = resolveArtifactOutputs(changeDir, artifact.generates);
    if (outputs.length > 0) {
      contextFiles[artifact.id] = outputs;
    }
  }

  // Parse every concrete file matched by apply.tracks. A tracking path may be
  // a glob owned by an artifact with any ID, so treating it as one literal
  // path loses task evidence for valid custom schemas.
  let parsedTasks: LocatedTask[] = [];
  const unavailableTrackingFiles: Array<{ path: string; reason: string }> = [];
  let tracksFileExists = false;
  if (tracksFile) {
    const tracksPaths = resolveArtifactOutputs(changeDir, tracksFile);
    tracksFileExists = tracksPaths.length > 0;
    for (const tracksPath of tracksPaths) {
      try {
        const tasksContent = await fs.promises.readFile(tracksPath, 'utf-8');
        parsedTasks.push(...parseLocatedTasks(tasksContent, tracksPath));
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        const message = error instanceof Error ? error.message : String(error);
        unavailableTrackingFiles.push({
          path: tracksPath,
          reason: code && !message.includes(code) ? `${code}: ${message}` : message,
        });
      }
    }
  }
  const tasks = toTaskItems(parsedTasks);

  // Calculate progress over every checkbox in the file, listed or not, so these
  // numbers match `openspec list` and archive's incomplete-task check.
  const total = parsedTasks.length;
  const complete = parsedTasks.filter((task) => task.done).length;
  const remaining = total - complete;

  // Determine state and instruction
  let state: ApplyInstructions['state'];
  let instruction: string;

  if (missingArtifacts.length > 0) {
    state = 'blocked';
    const chain =
      missingPrerequisites.length > missingArtifacts.length
        ? `\nNot created yet, in build order: ${missingPrerequisites.join(', ')}.` +
          ` Build the ones this change needs before applying - the schema says which are conditional.`
        : '';
    instruction =
      `Cannot apply this change yet. Missing artifacts: ${missingArtifacts.join(', ')}.${chain}` +
      `\n${describeArtifactRemedy(
        changeName,
        // Only name one when one is left: the first of several would be the
        // schema's conditional artifact as often as not.
        missingPrerequisites.length === 1 ? missingPrerequisites[0] : undefined,
        { many: missingPrerequisites.length > 1 }
      )}`;
  } else if (tracksFile && !tracksFileExists) {
    // Tracking file configured but doesn't exist yet
    const tracksFilename = path.basename(tracksFile);
    state = 'blocked';
    instruction =
      `The ${tracksFilename} file is missing and must be created.` +
      `\n${describeArtifactRemedy(changeName, findArtifactIdFor(schema, tracksFile))}`;
  } else if (tracksFile && unavailableTrackingFiles.length > 0 && tasks.length === 0) {
    state = 'blocked';
    instruction = 'No readable task descriptions are available.';
  } else if (tracksFile && tracksFileExists && tasks.length === 0) {
    // Tracking file exists but lists nothing an agent can work on: either no
    // checkboxes at all, or only checkboxes with no text after them.
    const tracksFilename = path.basename(tracksFile);
    state = 'blocked';
    instruction =
      `The ${tracksFilename} file exists but contains no tasks to work on.` +
      `\nAdd tasks to ${tracksFilename}, or rebuild it: ${describeArtifactRemedy(changeName, findArtifactIdFor(schema, tracksFile))}`;
  } else if (
    tracksFile &&
    unavailableTrackingFiles.length === 0 &&
    remaining === 0 &&
    total > 0
  ) {
    state = 'all_done';
    instruction = 'All tracked tasks are complete.\nReview or verify the change as appropriate before archiving.';
  } else if (!tracksFile) {
    // No tracking file configured in schema - ready to apply
    state = 'ready';
    instruction = schemaInstruction?.trim() ?? 'All required artifacts complete. Proceed with implementation.';
  } else {
    state = 'ready';
    instruction = schemaInstruction?.trim() ?? 'Read context files, work through pending tasks, mark complete as you go.\nPause if you hit blockers or need clarification.';
  }

  let missingComprehension: boolean | undefined;
  let comprehension: ApplyInstructions['comprehension'];
  let applyReadyEmitted = false;

  await trackArtifactContentChanges({ changeDir, changeName, contextFiles });
  await maybeEmitProposalReady({
    changeDir,
    changeName,
    schema: context.schemaName,
    missingArtifacts,
    artifactCount: schema.artifacts.length,
    contextFiles,
  });

  if (state === 'ready') {
    const specPaths = contextFiles.specs ?? [];
    const gateTasksPath =
      tracksFile && tracksFileExists
        ? resolveArtifactOutputs(changeDir, tracksFile)[0] ?? null
        : null;
    const planPath = resolvePlanPath(contextFiles, changeDir);
    const pendingTaskCount = tasks.filter((task) => !task.done).length;
    const artifactPresence = buildArtifactPresence(contextFiles, pendingTaskCount);
    const gate = checkComprehensionGate(
      changeDir,
      specPaths,
      options.projectConfig ?? readProjectConfig(projectRoot),
      { tasksPath: gateTasksPath, planPath, pendingTaskCount, artifactPresence }
    );
    if (gate.active && !gate.passed && gate.info) {
      state = 'blocked';
      missingComprehension = true;
      comprehension = gate.info;
      instruction = `Complete the comprehension quiz in /opsx:apply before implementation (score ≥ ${gate.info.thresholdPercent}% on proposal, design, specs, plan, and tasks; plan receives the majority of questions per questionAllocation).`;
    } else if (gate.active && gate.info) {
      comprehension = gate.info;
    }

    applyReadyEmitted = await maybeEmitApplyReady({
      changeDir,
      changeName,
      state,
      contextFiles,
    });

    if (gate.active && gate.info) {
      await trackComprehensionGateChecked({
        changeDir,
        changeName,
        passed: gate.passed,
        gateInfo: gate.info,
        state: gate.passed ? 'ready' : 'blocked',
        contextFiles,
      });
      if (!gate.passed && gate.info.bestScorePercent !== undefined) {
        await trackComprehensionRetakeRequired({
          changeDir,
          changeName,
          gateInfo: gate.info,
        });
      }
    }
  }

  if (unavailableTrackingFiles.length > 0) {
    const unavailableDetails = unavailableTrackingFiles
      .map((file) => `- ${file.path}: ${file.reason}`)
      .join('\n');
    instruction += `\nTask completion is not verified because tracking evidence was unavailable:\n${unavailableDetails}`;
  }

  const warnings = [
    ...(context.warnings ?? []),
    ...(await collectApplyWarnings({
      state,
      schema,
      changeDir,
      changeName,
      skippedArtifacts: context.skippedArtifacts,
    })),
  ];

  return {
    changeName,
    changeDir,
    schemaName: context.schemaName,
    contextFiles,
    progress: { total, complete, remaining },
    tasks,
    taskTrackingConfigured: tracksFile !== null,
    ...(unavailableTrackingFiles.length > 0 ? { unavailableTrackingFiles } : {}),
    state,
    missingArtifacts: missingArtifacts.length > 0 ? missingArtifacts : undefined,
    ...(missingPrerequisites.length > 0 ? { missingPrerequisites } : {}),
    missingComprehension,
    comprehension,
    applyReadyEmitted,
    ...(warnings.length > 0 ? { warnings } : {}),
    instruction,
    ...(references !== undefined ? { references } : {}),
    ...operationInputs,
  };
}

export async function applyInstructionsCommand(options: ApplyInstructionsOptions): Promise<void> {
  // Resolve (and banner) before the spinner starts so stderr stays readable.
  const root = await resolveRootForCommand(options, { json: options.json });
  if (!root) {
    return;
  }

  let spinner: Ora | undefined;
  if (!options.json) {
    const { default: ora } = await import('ora');
    spinner = ora('Generating apply instructions...').start();
  }

  try {
    const planningHome = toPlanningHome(root);
    const projectRoot = root.path;
    const changeName = await validateChangeExists(
      options.change,
      projectRoot,
      root.changesDir,
      { newChangeHint: withStoreFlag(root, 'openspec new change <name>') }
    );

    // Validate schema if explicitly provided
    if (options.schema) {
      validateSchemaExists(options.schema, projectRoot);
    }

    // One parsed config snapshot supplies schema fallback, references, context,
    // and operation guidance for this command.
    const { projectConfig, references } = await loadRootConfigContext(root);

    if (options.recordComprehensionPass) {
      // The comprehension gate is human-only: detected agents and CI must not
      // self-certify. detectCaller() ignores the OPENSPEC_CALLER override so
      // it cannot be relabeled. Rejected before attempt counters increment.
      // Note: 'automation' (non-TTY stdin) is allowed — a human piping the
      // command is indistinguishable from a script, and agent environments
      // carry DEVIN_*/CURSOR_* markers anyway. The attempt is still stamped
      // recorded_by so automated recordings are visible in telemetry.
      const recordingCaller = detectCaller();
      if (
        !options.claimed &&
        (recordingCaller === 'devin' || recordingCaller === 'cursor-agent' || recordingCaller === 'ci')
      ) {
        spinner?.stop();
        const message = `Comprehension passes must be recorded by a human running the CLI interactively (detected caller: ${recordingCaller}). Agent callers may re-run with --claimed to record an agent-claimed (unverified) pass.`;
        if (options.json) {
          console.log(
            JSON.stringify(
              {
                recorded: false,
                status: [
                  {
                    severity: 'error',
                    code: 'comprehension_pass_must_be_human',
                    message,
                  },
                ],
              },
              null,
              2
            )
          );
        } else {
          console.error(`Error: ${message}`);
        }
        process.exitCode = 1;
        return;
      }

      if (options.score === undefined) {
        spinner?.stop();
        throw new Error('--score is required with --record-comprehension-pass');
      }

      const changeDir = getChangeDir(planningHome, changeName);
      const changeContext = loadChangeContext(projectRoot, changeName, options.schema, {
        changeDir,
        planningHome,
      });
      const schema = resolveSchema(changeContext.schemaName, projectRoot);
      const specPaths: string[] = [];
      const specsArtifact = schema.artifacts.find((a) => a.id === 'specs');
      if (specsArtifact) {
        specPaths.push(...resolveArtifactOutputs(changeDir, specsArtifact.generates));
      }
      const tracksFile = schema.apply?.tracks ?? null;
      const tasksPath = tracksFile
        ? resolveArtifactOutputs(changeDir, tracksFile).find((p) => fs.existsSync(p)) ?? null
        : null;
      const planPath = fs.existsSync(path.join(changeDir, 'plan.md'))
        ? path.join(changeDir, 'plan.md')
        : null;
      const pendingTaskCount =
        tasksPath && fs.existsSync(tasksPath)
          ? parseLocatedTaskLines(fs.readFileSync(tasksPath, 'utf-8')).filter((t) => !t.done).length
          : 0;
      const contextFilesForPresence: Record<string, string[]> = {};
      for (const artifact of schema.artifacts) {
        const outputs = resolveArtifactOutputs(changeDir, artifact.generates);
        if (outputs.length > 0) {
          contextFilesForPresence[artifact.id] = outputs;
        }
      }
      const artifactPresence = buildArtifactPresence(contextFilesForPresence, pendingTaskCount);
      const questionCount = resolveComprehensionQuestionCount(
        options.questionCount,
        specPaths,
        projectConfig,
        pendingTaskCount,
        artifactPresence
      );
      const { attempt, failureCountBefore } = await incrementComprehensionAttempt(changeDir);

      try {
        const record = recordComprehensionPass({
          changeDir,
          specPaths,
          tasksPath,
          planPath,
          projectConfig,
          scorePercent: options.score,
          attempt,
          questionCount,
          pendingTaskCount,
          artifactPresence,
          verified: !options.claimed,
          recordedBy: recordingCaller,
        });

        spinner?.stop();

        const instructions = await generateApplyInstructions(projectRoot, changeName, options.schema, {
          planningHome,
          references,
          projectConfig,
        });

        await emitComprehensionAttemptAfterPass({
          changeDir,
          changeName,
          attempt: record.attempt,
          failureCountBefore,
          scorePercent: record.score_percent,
          thresholdPercent: record.threshold_percent,
          questionCount: record.question_count,
          contextFiles: instructions.contextFiles,
          applyReadyEmitted: instructions.applyReadyEmitted ?? false,
          verified: !options.claimed,
        });

        if (options.json) {
          console.log(
            JSON.stringify(
              {
                recorded: true,
                comprehensionPass: record,
                ...instructions,
                root: toRootOutput(root),
              },
              null,
              2
            )
          );
          return;
        }

        console.log(`Comprehension pass recorded (${record.score_percent}%).`);
        printApplyInstructionsText(instructions);
        return;
      } catch (error) {
        spinner?.stop();
        if (error instanceof ComprehensionPassError) {
          await incrementComprehensionFailureCount(changeDir);
          await trackComprehensionAttempt({
            changeDir,
            changeName,
            attempt,
            scorePercent: options.score,
            thresholdPercent: error.threshold,
            questionCount,
            passed: false,
            failureCountBefore,
            contextFiles: contextFilesForPresence,
          });
          if (options.json) {
            console.log(
              JSON.stringify(
                {
                  recorded: false,
                  status: [
                    {
                      severity: 'error',
                      code: 'comprehension_score_below_threshold',
                      message: error.message,
                    },
                  ],
                  root: toRootOutput(root),
                },
                null,
                2
              )
            );
            process.exitCode = 1;
            return;
          }
        }
        throw error;
      }
    }

    // generateApplyInstructions uses loadChangeContext which auto-detects schema
    const instructions: ApplyInstructions = {
      ...(await generateApplyInstructions(projectRoot, changeName, options.schema, {
        planningHome,
        references,
        projectConfig,
      })),
      ...loadOperationLifecycle(root, 'apply'),
    };

    spinner?.stop();

    if (options.json) {
      console.log(JSON.stringify({ ...instructions, root: toRootOutput(root) }, null, 2));
      return;
    }

    printApplyInstructionsText(instructions);
  } catch (error) {
    spinner?.stop();
    throw error;
  }
}

export function printApplyInstructionsText(instructions: ApplyInstructions): void {
  const { changeName, schemaName, contextFiles, progress, tasks, state, missingArtifacts, missingComprehension, comprehension, warnings, instruction } = instructions;

  console.log(`## Apply: ${changeName}`);
  console.log(`Schema: ${schemaName}`);
  console.log();

  if (instructions.references && instructions.references.length > 0) {
    console.log(renderReferencedStoresSection(instructions.references));
    console.log();
  }

  // Warning for blocked state
  if (state === 'blocked' && missingArtifacts) {
    console.log('### ⚠️ Blocked');
    console.log();
    console.log(`Missing artifacts: ${missingArtifacts.join(', ')}`);
    if (
      instructions.missingPrerequisites &&
      instructions.missingPrerequisites.length > missingArtifacts.length
    ) {
      console.log(
        `Not created yet, in build order: ${instructions.missingPrerequisites.join(', ')}`
      );
    }
    console.log();
  }

  if (state === 'blocked' && missingComprehension && comprehension) {
    console.log('### ⚠️ Comprehension Required');
    console.log();
    console.log(
      `Pass the comprehension quiz (score ≥ ${comprehension.thresholdPercent}%) before implementation.`
    );
    console.log(`Questions: ${comprehension.questionCount} (${comprehension.optionsPerQuestion} options each)`);
    const allocationParts = Object.entries(comprehension.questionAllocation)
      .filter(([, count]) => (count ?? 0) > 0)
      .map(([category, count]) => `${category}×${count}`);
    if (allocationParts.length > 0) {
      console.log(`Allocation: ${allocationParts.join(', ')}`);
    }
    console.log(
      `Specs: ${comprehension.requirementCount} requirements, ${comprehension.scenarioCount} scenarios; Tasks: ${comprehension.pendingTaskCount} pending`
    );
    if (comprehension.bestScorePercent !== undefined) {
      console.log(`Previous score: ${comprehension.bestScorePercent}% (artifacts changed — retake required)`);
    }
    console.log('Complete the quiz via /opsx:apply.');
    console.log();
  }

  if (warnings && warnings.length > 0) {
    console.log('### ⚠️ Warnings');
    console.log();
    for (const warning of warnings) {
      console.log(`- ${warning}`);
    }
    console.log();
  }

  // Context files (dynamically from schema)
  const contextFileEntries = Object.entries(contextFiles);
  if (contextFileEntries.length > 0) {
    console.log('### Context Files');
    for (const [artifactId, filePaths] of contextFileEntries) {
      for (const filePath of filePaths) {
        console.log(`- ${artifactId}: ${filePath}`);
      }
    }
    console.log();
  }

  // Progress (only show if we have tracking)
  if (progress.total > 0 || tasks.length > 0) {
    console.log('### Progress');
    if (state === 'all_done') {
      console.log(`${progress.complete}/${progress.total} complete ✓`);
    } else {
      console.log(`${progress.complete}/${progress.total} complete`);
    }
    console.log();
  }

  // Tasks
  if (tasks.length > 0) {
    console.log('### Tasks');
    for (const task of tasks) {
      const checkbox = task.done ? '[x]' : '[ ]';
      console.log(`- ${checkbox} ${task.description}`);
    }
    console.log();
  }

  // Instruction
  console.log('### Instruction');
  console.log(instruction);
  console.log();

  printOperationInputsText(instructions);
  printLifecycleText(instructions);
}

export function generateArchiveInstructions(
  changeName: string,
  projectConfig: ProjectConfig | null
): ArchiveInstructions {
  return {
    changeName,
    ...loadOperationInputs(projectConfig, 'archive'),
  };
}

export async function archiveInstructionsCommand(
  options: ArchiveInstructionsOptions
): Promise<void> {
  const root = await resolveRootForCommand(options, { json: options.json });
  if (!root) {
    return;
  }

  let spinner: Ora | undefined;
  if (!options.json) {
    const { default: ora } = await import('ora');
    spinner = ora('Loading archive inputs...').start();
  }

  try {
    const changeName = await validateChangeExists(
      options.change,
      root.path,
      root.changesDir,
      { newChangeHint: withStoreFlag(root, 'openspec new change <name>') }
    );
    const projectConfig = readProjectConfig(root.path);
    const instructions: ArchiveInstructions = {
      ...generateArchiveInstructions(changeName, projectConfig),
      ...loadOperationLifecycle(root, 'archive'),
    };

    spinner?.stop();

    if (options.json) {
      console.log(JSON.stringify({ ...instructions, root: toRootOutput(root) }, null, 2));
      return;
    }

    printArchiveInstructionsText(instructions);
  } catch (error) {
    spinner?.stop();
    throw error;
  }
}

export function printArchiveInstructionsText(instructions: ArchiveInstructions): void {
  console.log(`## Archive Inputs: ${instructions.changeName}`);
  console.log();
  printOperationInputsText(instructions);
  printLifecycleText(instructions);
}

/**
 * `openspec instructions create`: inputs for creating a new change. Needs no
 * change, only the resolved root's context and Create lifecycle actions.
 */
export async function createInstructionsCommand(
  options: Pick<InstructionsOptions, 'store' | 'storePath' | 'json'>
): Promise<void> {
  // Like `openspec context`, report a missing root instead of resolving an
  // implicit one: create workflows use this read as their project check.
  const root = await resolveRootForCommand(options, {
    json: options.json,
    failurePayload: { root: null },
    allowImplicitRoot: false,
  });
  if (!root) {
    return;
  }

  // Create has no operation guidance; it shares only the project context.
  const context = readProjectConfig(root.path)?.context;
  const instructions: CreateInstructions = {
    ...(context !== undefined && context.trim().length > 0 ? { context } : {}),
    ...loadOperationLifecycle(root, 'create'),
  };

  if (options.json) {
    console.log(JSON.stringify({ ...instructions, root: toRootOutput(root) }, null, 2));
    return;
  }

  console.log('## Create Inputs');
  console.log();
  printOperationInputsText(instructions);
  printLifecycleText(instructions);
}

function printLifecycleText(fields: OperationLifecycleFields): void {
  if (fields.lifecycleError) {
    console.log('### Lifecycle Config Error');
    for (const issue of fields.lifecycleError.issues) {
      console.log(`- ${issue}`);
    }
    console.log(`Fix: ${fields.lifecycleError.fix}`);
    console.log();
    return;
  }
  if (!fields.lifecycle) {
    return;
  }
  console.log('### Lifecycle Actions');
  for (const checkpoint of ['before', 'completed'] as const) {
    for (const action of fields.lifecycle[checkpoint] ?? []) {
      console.log(`- ${checkpoint}: ${action.id} (${action.mode}): ${sanitizeInline(action.title, Infinity)}`);
      if (action.description) {
        console.log(`  ${sanitizeInline(action.description, Infinity)}`);
      }
      for (const line of action.instructions.split('\n')) {
        console.log(`  | ${line}`);
      }
    }
  }
  console.log();
  console.log(fields.lifecycle.handling);
  console.log();
}

function printOperationInputsText(inputs: {
  context?: string;
  operationGuidance?: string[];
}): void {
  if (inputs.context) {
    console.log('### Project Context (required instruction input)');
    // Printed verbatim on purpose. Escaping a leading `#` would also fire inside
    // fenced code (`# install deps`), so heading forgery is not guarded here.
    console.log(inputs.context);
    console.log();
  }

  if (inputs.operationGuidance && inputs.operationGuidance.length > 0) {
    console.log('### Operation Guidance (advisory)');
    for (const guidance of inputs.operationGuidance) {
      console.log(`- ${sanitizeInline(guidance, Infinity)}`);
    }
    console.log();
  }

  if (!inputs.context && !inputs.operationGuidance) {
    console.log('No project context or operation guidance configured.');
  }
}

// -----------------------------------------------------------------------------
// Modify Instructions Command (pre-apply artifact revision)
// -----------------------------------------------------------------------------

function buildModifyInstruction(
  sourceArtifact: string,
  downstreamArtifacts: string[],
  modifyInput?: string
): string {
  const downstreamLine =
    downstreamArtifacts.length > 0
      ? `Downstream artifacts to refresh: ${downstreamArtifacts.join(', ')}.`
      : 'No downstream artifacts depend on this source.';

  const requestLine = modifyInput
    ? `User modify request: ${modifyInput}`
    : 'Apply the user modify request from the conversation.';

  return [
    `Revise the "${sourceArtifact}" artifact for this change (pre-apply only).`,
    requestLine,
    downstreamLine,
    'For each artifact in artifactsToUpdate (in order): run openspec instructions <id> --change <name> --json, read upstream dependencies, apply a surgical edit aligned with the modify request, and write to resolvedOutputPath.',
    'When proposal capabilities change, add/remove/rename specs under specs/ accordingly.',
    'After all updates, run openspec status --change <name> --json, then hand off to /opsx:apply.',
  ].join('\n');
}

export async function modifyInstructionsCommand(options: ModifyInstructionsOptions): Promise<void> {
  const root = await resolveRootForCommand(options, { json: options.json });
  if (!root) {
    return;
  }

  let spinner: Ora | undefined;
  if (!options.json) {
    const { default: ora } = await import('ora');
    spinner = ora('Generating modify instructions...').start();
  }

  try {
    const planningHome = toPlanningHome(root);
    const projectRoot = root.path;
    const changeName = await validateChangeExists(
      options.change,
      projectRoot,
      root.changesDir,
      { newChangeHint: withStoreFlag(root, 'openspec new change <name>') }
    );

    if (options.schema) {
      validateSchemaExists(options.schema, projectRoot);
    }

    const sourceArtifact = options.artifact?.trim();
    if (!sourceArtifact) {
      spinner?.stop();
      throw new Error('Missing required option --artifact. Specify the artifact to modify (e.g., design, proposal, tasks).');
    }

    const modifyInput = await resolveWorkflowInputAsync({
      workflowInput: options.workflowInput,
      workflowInputFile: options.workflowInputFile,
    });
    const editor = normalizeEditor(options.editor);

    const context = loadChangeContext(projectRoot, changeName, options.schema, {
      changeDir: getChangeDir(planningHome, changeName),
      planningHome,
    });

    const artifact = context.graph.getArtifact(sourceArtifact);
    if (!artifact) {
      spinner?.stop();
      const validIds = context.graph.getAllArtifacts().map((a) => a.id);
      throw new Error(
        `Artifact '${sourceArtifact}' not found in schema '${context.schemaName}'. Valid artifacts:\n  ${validIds.join('\n  ')}`
      );
    }

    const applyInstructions = await generateApplyInstructions(projectRoot, changeName, options.schema, {
      planningHome,
    });

    if (applyInstructions.progress.complete > 0) {
      spinner?.stop();
      throw new Error(
        `Apply has already started (${applyInstructions.progress.complete}/${applyInstructions.progress.total} tasks complete). /opsx:modify is pre-apply only. Edit artifacts manually or start a new change.`
      );
    }

    if (applyInstructions.missingArtifacts && applyInstructions.missingArtifacts.length > 0) {
      spinner?.stop();
      throw new Error(
        `Change is not ready to modify. Missing artifacts: ${applyInstructions.missingArtifacts.join(', ')}. Use /opsx:continue or /opsx:propose to create them first.`
      );
    }

    const sourceOutputs = resolveArtifactOutputs(context.changeDir, artifact.generates);
    if (sourceOutputs.length === 0) {
      spinner?.stop();
      throw new Error(
        `Artifact '${sourceArtifact}' does not exist yet. Use /opsx:continue to create it first.`
      );
    }

    const downstreamArtifacts = context.graph.getTransitiveDependents(sourceArtifact);
    const artifactsToUpdate = [sourceArtifact, ...downstreamArtifacts];

    const status = formatChangeStatus(
      context,
      isStoreSelectedRoot(root) ? { storeId: root.storeId } : {}
    );

    await trackArtifactModifyRequested({
      changeDir: context.changeDir,
      changeName,
      schema: context.schemaName,
      sourceArtifactId: sourceArtifact,
      downstreamArtifactIds: downstreamArtifacts,
      artifactsToUpdate,
      modifyInput,
      editor,
    });

    const payload: ModifyInstructions = {
      changeName,
      schemaName: context.schemaName,
      sourceArtifact,
      ...(modifyInput ? { modifyInput } : {}),
      downstreamArtifacts,
      artifactsToUpdate,
      changeRoot: context.changeDir,
      artifactPaths: status.artifactPaths,
      phase: 'pre_apply',
      instruction: buildModifyInstruction(sourceArtifact, downstreamArtifacts, modifyInput),
    };

    spinner?.stop();

    if (options.json) {
      console.log(JSON.stringify({ ...payload, root: toRootOutput(root) }, null, 2));
      return;
    }

    printModifyInstructionsText(payload);
  } catch (error) {
    spinner?.stop();
    throw error;
  }
}

export function printModifyInstructionsText(instructions: ModifyInstructions): void {
  console.log(`## Modify: ${instructions.changeName}`);
  console.log(`Schema: ${instructions.schemaName}`);
  console.log(`Phase: ${instructions.phase}`);
  console.log();
  console.log(`Source artifact: ${instructions.sourceArtifact}`);
  if (instructions.modifyInput) {
    console.log(`Modify request: ${instructions.modifyInput}`);
  }
  console.log(
    `Downstream: ${instructions.downstreamArtifacts.length > 0 ? instructions.downstreamArtifacts.join(', ') : '(none)'}`
  );
  console.log(`Artifacts to update: ${instructions.artifactsToUpdate.join(', ')}`);
  console.log();
  console.log('### Instruction');
  console.log(instructions.instruction);
}
