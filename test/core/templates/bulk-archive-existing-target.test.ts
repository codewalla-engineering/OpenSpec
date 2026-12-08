import { describe, expect, it } from 'vitest';

import {
  getBulkArchiveChangeSkillTemplate,
  getOpsxBulkArchiveCommandTemplate,
} from '../../../src/core/templates/skill-templates.js';

const skill = getBulkArchiveChangeSkillTemplate();
const command = getOpsxBulkArchiveCommandTemplate();

// Both delivery surfaces must carry the same contract; every behavioral
// assertion below runs against each body.
const bodies: Array<[string, string]> = [
  ['skill', skill.instructions],
  ['command', command.content],
];

function archiveStep(body: string, label: string): string {
  const start = body.indexOf('   b. **Archive via the CLI**:');
  const end = body.indexOf('   c. **Lifecycle completed**');

  expect(start, label).toBeGreaterThanOrEqual(0);
  expect(end, label).toBeGreaterThan(start);

  return body.slice(start, end);
}

describe('bulk archive delegates execution to the CLI (#1827 follow-up)', () => {
  // POSIX `mv` moves changeRoot *inside* an existing target directory and
  // exits 0, which is how #1827 produced archive/<target>/<target>/ recorded
  // as success. The CLI owns target naming and collision checks now, so the
  // agent must never move changeRoot itself.
  it('archives each change through openspec archive and never moves changeRoot', () => {
    for (const [label, body] of bodies) {
      expect(body, label).toContain('openspec archive "<name>" --json --yes');
      expect(body, label).toContain('--skip-specs');
      expect(body, label).not.toContain('mv "<changeRoot>"');
      expect(body, label).not.toContain('mkdir -p "<planningHome.changesDir>/archive"');
      expect(body, label).toContain('Never move `changeRoot` yourself');
      expect(body, label).toContain('no manual-move fallback');
    }
  });

  it('records CLI collision failures per change and continues the batch', () => {
    for (const [label, body] of bodies) {
      const step = archiveStep(body, label);

      expect(step, label).toContain('The CLI owns archive-target naming and collision checks');
      expect(step, label).toContain('`Archive directory already exists` error is recorded as Failed');
      expect(step, label).toContain('the batch continues');
      expect(step, label).toContain('record that change as Failed with the CLI\'s error and continue to the\n      next change');
    }
  });

  it('keeps per-change failure isolation without a manual-move fallback', () => {
    for (const [label, body] of bodies) {
      const step = archiveStep(body, label);

      expect(step, label).toContain('on non-zero exit or invalid JSON,');
      expect(step, label).toContain('do not stop the batch for one failure');
      expect(step, label).toContain('A failed CLI archive leaves\n        the change in place');
    }
  });
});
