import { describe, expect, it } from 'vitest';

import {
  getArchiveChangeSkillTemplate,
  getOpsxArchiveCommandTemplate,
} from '../../../src/core/templates/skill-templates.js';

const bodies: Array<[string, string]> = [
  ['skill', getArchiveChangeSkillTemplate().instructions],
  ['command', getOpsxArchiveCommandTemplate().content],
];

describe('archive delegates execution to the CLI (#2276 follow-up)', () => {
  // Archive-target naming, collision checks, and the move are owned by
  // `openspec archive`. The agent must never reproduce them: a manual `mv`
  // bypasses validation, spec merging, and telemetry.
  it('invokes openspec archive with --json --yes and never moves changeRoot', () => {
    for (const [label, body] of bodies) {
      expect(body, label).toContain('openspec archive "<name>" --json --yes');
      expect(body, label).toContain('--skip-specs');
      expect(body, label).not.toContain('mv "<changeRoot>"');
      expect(body, label).not.toContain('mkdir -p "<planningHome.changesDir>/archive"');
      expect(body, label).toContain('Never move `changeRoot` yourself');
      expect(body, label).toContain('no manual-move fallback');
    }
  });

  it('surfaces CLI collision errors instead of pre-checking the target', () => {
    for (const [label, body] of bodies) {
      const archiveStep = body.slice(
        body.indexOf('5. **Perform the archive via the CLI**'),
        body.indexOf('6. **Display summary**')
      );

      expect(archiveStep, label).toContain('On non-zero exit or\n     invalid JSON, report the error and stop');
      expect(archiveStep, label).toContain('The CLI\'s error already names the\n     cause');
      // Target naming is the CLI's job; the agent must not compute
      // `YYYY-MM-DD-<name>` itself.
      expect(archiveStep, label).not.toContain('<target-name>');
      expect(archiveStep, label).not.toContain('YYYY-MM-DD-');
    }
  });

  it('reports failure output that leaves changeRoot in place', () => {
    for (const [label, body] of bodies) {
      const errorOutput = body.slice(body.indexOf('**Output On Error**'));

      expect(errorOutput, label).toContain('The change was not archived; `changeRoot` remains in place.');
    }
  });
});
