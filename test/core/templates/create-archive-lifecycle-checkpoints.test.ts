import { describe, it, expect } from 'vitest';
import {
  getOpsxProposeCommandTemplate,
  getOpsxProposeSkillTemplate,
} from '../../../src/core/templates/workflows/propose.js';
import {
  getNewChangeSkillTemplate,
  getOpsxNewCommandTemplate,
} from '../../../src/core/templates/workflows/new-change.js';
import { getFfChangeSkillTemplate, getOpsxFfCommandTemplate } from '../../../src/core/templates/workflows/ff-change.js';
import { getExploreSkillTemplate, getOpsxExploreCommandTemplate } from '../../../src/core/templates/workflows/explore.js';
import { getOnboardSkillTemplate, getOpsxOnboardCommandTemplate } from '../../../src/core/templates/workflows/onboard.js';
import {
  getArchiveChangeSkillTemplate,
  getOpsxArchiveCommandTemplate,
} from '../../../src/core/templates/workflows/archive-change.js';
import {
  getBulkArchiveChangeSkillTemplate,
  getOpsxBulkArchiveCommandTemplate,
} from '../../../src/core/templates/workflows/bulk-archive-change.js';

/** The text of one numbered step, up to the next numbered step or bold section. */
function step(body: string, n: number): string {
  const start = body.indexOf(`\n${n}. **`);
  expect(start, `step ${n} exists`).toBeGreaterThan(-1);
  const next = body.indexOf(`\n${n + 1}. **`, start);
  return body.slice(start, next === -1 ? body.indexOf('\n**', start + 1) : next);
}

const proposeBodies: Array<[string, string]> = [
  ['propose skill', getOpsxProposeSkillTemplate().instructions],
  ['propose command', getOpsxProposeCommandTemplate().content],
];
const newBodies: Array<[string, string]> = [
  ['new skill', getNewChangeSkillTemplate().instructions],
  ['new command', getOpsxNewCommandTemplate().content],
];
const ffBodies: Array<[string, string]> = [
  ['fast-forward skill', getFfChangeSkillTemplate().instructions],
  ['fast-forward command', getOpsxFfCommandTemplate().content],
];
const exploreBodies: Array<[string, string]> = [
  ['explore skill', getExploreSkillTemplate().instructions],
  ['explore command', getOpsxExploreCommandTemplate().content],
];
const onboardBodies: Array<[string, string]> = [
  ['onboard skill', getOnboardSkillTemplate().instructions],
  ['onboard command', getOpsxOnboardCommandTemplate().content],
];
const creators = [...newBodies, ...proposeBodies, ...ffBodies, ...exploreBodies, ...onboardBodies];
const archiveBodies: Array<[string, string]> = [
  ['archive skill', getArchiveChangeSkillTemplate().instructions],
  ['archive command', getOpsxArchiveCommandTemplate().content],
];
const bulkBodies: Array<[string, string]> = [
  ['bulk-archive skill', getBulkArchiveChangeSkillTemplate().instructions],
  ['bulk-archive command', getOpsxBulkArchiveCommandTemplate().content],
];

const CREATE_READ = 'openspec instructions create --json';

describe('lifecycle checkpoints never call the lookup command', () => {
  it('takes actions from operation reads only', () => {
    for (const [label, body] of [...proposeBodies, ...newBodies, ...archiveBodies, ...bulkBodies]) {
      expect(body, label).not.toMatch(/```bash\n\s*openspec lifecycle actions/);
      expect(body, label).toContain('never from `openspec lifecycle actions`');
      expect(body, label).toContain(
        'What an action does, including pausing for input, comes from its own `instructions`'
      );
    }
  });
});

describe('change.create.before in propose', () => {
  it('reads create inputs in step 2 instead of openspec context and config.yaml', () => {
    for (const [label, body] of proposeBodies) {
      const s2 = step(body, 2);
      expect(s2, label).toContain(`\`${CREATE_READ}\``);
      expect(s2, label).toContain('`lifecycle` (`before`, `completed`, `handling`) or `lifecycleError`');
      expect(s2, label).toContain('When both are absent, skip the lifecycle checkpoints.');
      expect(s2, label).not.toContain('config.yaml');
    }
  });

  it('falls back to openspec context when the CLI predates instructions create', () => {
    for (const [label, body] of proposeBodies) {
      const s2 = step(body, 2);
      expect(s2, label).toContain('If the JSON has no `root` field, the CLI predates `instructions create`');
      expect(s2, label).toContain('Run `openspec context --json` the same way');
      expect(s2, label).toContain('continue without early project context or lifecycle actions');
    }
  });
});

describe('change.create.before in new', () => {
  it('uses the create read as the project check, before openspec new change', () => {
    for (const [label, body] of newBodies) {
      const s3 = step(body, 3);
      expect(s3, label).toContain(`\`${CREATE_READ}\``);
      expect(s3, label).toContain('as the **Project check** for creation');
    }
  });

  it('falls back to the list-based project check when the CLI predates instructions create', () => {
    for (const [label, body] of newBodies) {
      expect(step(body, 3), label).toContain(
        'If an older CLI returns JSON without a `root` field, use `openspec list --json` for the check and continue without lifecycle actions.'
      );
    }
  });

});

describe('Create checkpoints in every built-in creator', () => {
  it.each(creators)('%s brackets the scaffold with actions from the initial read', (_label, body) => {
    const read = body.indexOf(CREATE_READ);
    const error = body.indexOf('If `lifecycleError` is present');
    const before = body.indexOf('If `lifecycle.before` is present');
    const scaffolds = [...body.matchAll(/^(?: *|1\. Run `)openspec new change "<name>"/gm)];
    const firstScaffold = scaffolds[0]?.index ?? -1;
    const lastScaffold = scaffolds.at(-1)?.index ?? -1;
    const failure = body.indexOf('If `openspec new change` fails');
    const completed = body.indexOf('handle `lifecycle.completed` once');
    const status = body.indexOf('openspec status --change', firstScaffold);

    expect(read).toBeGreaterThanOrEqual(0);
    expect(error).toBeGreaterThan(read);
    expect(before).toBeGreaterThan(error);
    expect(firstScaffold).toBeGreaterThan(before);
    expect(failure).toBeGreaterThan(lastScaffold);
    expect(completed).toBeGreaterThan(failure);
    expect(status).toBeGreaterThan(completed);
    expect(body.slice(completed, status)).toContain('before writing any planning artifacts');
    expect(body).not.toMatch(/^ *openspec lifecycle actions/m);
  });

  it.each(exploreBodies)('%s handles Create only within confirmed new-change capture', (_label, body) => {
    const gate = body.indexOf('Once creation is confirmed');
    const existing = body.indexOf('### When a change exists');
    expect(gate).toBeGreaterThan(-1);
    expect(body.indexOf(CREATE_READ)).toBeGreaterThan(gate);
    expect(body.lastIndexOf('lifecycle.completed')).toBeLessThan(existing);
    expect(body.slice(existing)).not.toContain(CREATE_READ);
  });

  it.each(onboardBodies)('%s handles Create only for the real change and uses the Apply workflow', (_label, body) => {
    const acknowledged = body.indexOf('Wait for user acknowledgment before proceeding.');
    const create = body.indexOf('## Phase 4: Create the Change');
    const plan = body.indexOf('## Phase 5: Proposal');
    expect(acknowledged).toBeGreaterThan(-1);
    expect(create).toBeGreaterThan(acknowledged);
    expect(body.indexOf(CREATE_READ)).toBeGreaterThan(create);
    expect(body.lastIndexOf('lifecycle.completed')).toBeLessThan(plan);
    const apply = body.slice(body.indexOf('## Phase 9: Apply'), body.indexOf('## Phase 10: Archive'));
    expect(apply).toContain('/opsx:apply');
    expect(apply).toContain('If Apply pauses or is blocked');
    expect(apply).toContain('If Apply is unavailable');
  });

  it.each([...newBodies, ...proposeBodies, ...ffBodies, ...onboardBodies])('%s skips creation when resuming', (_label, body) => {
    expect(body.indexOf('continuing an existing change')).toBeGreaterThanOrEqual(0);
    expect(body.indexOf('continuing an existing change')).toBeLessThan(body.indexOf('If `lifecycle.before` is present'));
  });
});

describe('change.archive.* in archive', () => {
  it('reads lifecycle from the existing archive-inputs read', () => {
    for (const [label, body] of archiveBodies) {
      const s1 = step(body, 1);
      expect(s1, label).toContain('openspec instructions archive --change "<name>" --json');
      expect(s1, label).toContain('`lifecycle` (`before`, `completed`,\n   `handling`) or `lifecycleError`');
      expect(s1, label).toContain('Older CLIs omit both. When both are absent, skip every lifecycle step below.');
      expect(s1, label).toContain('no lifecycle actions');
    }
  });

  it('handles before, or stops on lifecycleError, before invoking openspec archive', () => {
    for (const [label, body] of archiveBodies) {
      const s4 = step(body, 4);
      const s5 = step(body, 5);
      const error = s5.indexOf('If `lifecycleError` is present');
      const before = s5.indexOf('If `lifecycle.before` is present, handle it once');
      const invoke = s5.indexOf('openspec archive "<name>" --json --yes');
      const completed = s5.indexOf('If `lifecycle.completed` is present, handle it once');
      expect(error, label).toBeGreaterThan(-1);
      expect(before, label).toBeGreaterThan(error);
      expect(invoke, label).toBeGreaterThan(before);
      expect(completed, label).toBeGreaterThan(invoke);
      expect(s5, label).toContain('Archiving never reaches `lifecycle.completed`');
      // A cancelled sync prompt must skip both checkpoints and the invocation.
      expect(s4, label).toContain('"Cancel" — stop, do not archive');
      expect(s4.indexOf('"Cancel" — stop, do not archive'), label).toBeLessThan(
        body.indexOf('5. **Perform the archive via the CLI**')
      );
    }
  });

  it('handles completed only after a successful openspec archive', () => {
    for (const [label, body] of archiveBodies) {
      const s5 = step(body, 5);
      const completed = s5.indexOf('If `lifecycle.completed` is present, handle it once following');
      expect(completed, label).toBeGreaterThan(s5.indexOf('openspec archive "<name>" --json --yes'));
      expect(s5.slice(completed), label).toContain('The change now lives at its archive path.');
    }
  });
});

describe('change.archive.* in bulk-archive', () => {
  it('reads lifecycle once from the existing archive-inputs read', () => {
    for (const [label, body] of bulkBodies) {
      const s2 = step(body, 2);
      expect(body.match(/openspec instructions archive --change/g), label).toHaveLength(1);
      expect(s2, label).toContain('`lifecycle` (`before`, `completed`,\n   `handling`) or `lifecycleError`');
      expect(s2, label).toContain('They apply to every change in the batch.');
      expect(s2, label).toContain('no lifecycle actions');
    }
  });

  it('stops the batch on lifecycleError and brackets each openspec archive invocation', () => {
    for (const [label, body] of bulkBodies) {
      const s8 = step(body, 8);
      const error = s8.indexOf('If `lifecycleError` is present');
      const before = s8.indexOf('a. **Lifecycle before**');
      const invoke = s8.indexOf('openspec archive "<name>" --json --yes');
      const completed = s8.indexOf('c. **Lifecycle completed**');
      expect(error, label).toBeGreaterThan(-1);
      expect(s8, label).toContain('stop the whole batch before any `openspec archive` invocation');
      expect(before, label).toBeGreaterThan(error);
      expect(invoke, label).toBeGreaterThan(before);
      expect(completed, label).toBeGreaterThan(invoke);
      expect(s8.slice(before, invoke), label).toContain('before invoking `openspec archive`.');
      expect(s8.slice(completed), label).toContain('Do not run completed actions for a change whose archive failed.');
    }
  });
});
