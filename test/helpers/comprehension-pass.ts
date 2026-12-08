import { recordComprehensionPass } from '../../src/core/comprehension/index.js';
import { resolveArtifactOutputs } from '../../src/core/artifact-graph/index.js';

/**
 * Minimal plan.md that satisfies validatePlan's required sections. Use for
 * spec-driven fixtures wherever `openspec validate` (or the delta-spec
 * validator) runs against the change.
 */
export const VALID_PLAN_MD = [
  '# Plan',
  '',
  '## Code Map',
  '- none',
  '',
  '## Implementation Order',
  '1. Do it',
  '',
  '## Test Plan',
  '- none',
  '',
  '## Risks',
  '- none',
  '',
  '## Done Definition',
  '- done',
  '',
].join('\n');

/**
 * Records a passing comprehension gate for a spec-driven change fixture.
 * Mirrors the paths generateApplyInstructions feeds to checkComprehensionGate:
 * the specs glob outputs, the apply.tracks file (tasks.md), and plan.md.
 * Call after all artifact files are written - the fingerprint covers contents.
 */
export function recordSpecDrivenComprehensionPass(changeDir: string): void {
  recordComprehensionPass({
    changeDir,
    specPaths: resolveArtifactOutputs(changeDir, 'specs/**/*.md'),
    tasksPath: resolveArtifactOutputs(changeDir, 'tasks.md')[0] ?? null,
    planPath: resolveArtifactOutputs(changeDir, 'plan.md')[0] ?? null,
    projectConfig: null,
    scorePercent: 100,
    attempt: 1,
    questionCount: 5,
  });
}
