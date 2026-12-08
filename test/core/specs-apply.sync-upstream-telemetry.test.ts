import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findSpecUpdates, buildUpdatedSpec } from '../../src/core/specs-apply.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHANGE_DIR = path.join(REPO_ROOT, 'openspec', 'changes', 'sync-upstream-fission-latest');
const MAIN_SPECS_DIR = path.join(REPO_ROOT, 'openspec', 'specs');

// The fork's telemetry delta must merge cleanly onto upstream's base
// telemetry spec: every MODIFIED requirement exists upstream, every REMOVED
// requirement is gone from the result, and every ADDED requirement lands.
describe('sync-upstream-fission-latest telemetry delta', () => {
  it('applies all MODIFIED and REMOVED operations against the base telemetry spec', async () => {
    const updates = await findSpecUpdates(CHANGE_DIR, MAIN_SPECS_DIR);
    const update = updates.find((u) => u.id === 'telemetry');
    expect(update, 'telemetry delta spec not found').toBeDefined();

    const { rebuilt, counts, warnings, noRequirementBlocks } = await buildUpdatedSpec(
      update!,
      'sync-upstream-fission-latest',
      { silent: true }
    );

    // "Immediate event sending" is MODIFIED in the delta but byte-identical to
    // the base spec, so the applier counts it as a no-op: 5 headers, 4 changes.
    expect(counts).toEqual({ added: 8, modified: 4, removed: 4, renamed: 0 });
    expect(noRequirementBlocks).toBe(false);
    expect(warnings).toEqual([]);

    for (const removed of [
      'Environment variable opt-out',
      'CI environment auto-disable',
      'First-run telemetry notice',
      'Anonymous user identification',
    ]) {
      expect(rebuilt).not.toContain(`### Requirement: ${removed}`);
    }

    for (const added of [
      'Throttled PostHog identify',
      'Auto-detected caller',
      'Identified user telemetry',
      'Internal workflow input telemetry',
      'Workflow funnel tracking',
      'Comprehension events',
      'Telemetry covers upstream commands',
      'Accepted archive telemetry gap',
    ]) {
      expect(rebuilt).toContain(`### Requirement: ${added}`);
    }

    // The modified requirements keep their names and gain the fork's content.
    expect(rebuilt).toContain('### Requirement: Command execution tracking');
    expect(rebuilt).toContain('Codewalla PostHog project');
  });
});
