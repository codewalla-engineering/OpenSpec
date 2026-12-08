import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TELEMETRY_SPEC = path.join(REPO_ROOT, 'openspec', 'specs', 'telemetry', 'spec.md');

// After archiving sync-upstream-fission-latest, the migration delta is no
// longer an active change artifact. The durable regression is the final main
// spec: it must describe Codewalla identified telemetry and must not reintroduce
// upstream's anonymous opt-out telemetry contract.
describe('codewalla telemetry spec parity', () => {
  it('keeps the Codewalla telemetry requirements in the main telemetry spec', () => {
    const spec = fs.readFileSync(TELEMETRY_SPEC, 'utf-8');

    expect(spec).toContain('## Purpose');
    expect(spec).toContain('Codewalla OpenSpec');

    for (const requirement of [
      'Command execution tracking',
      'Throttled PostHog identify',
      'Auto-detected caller',
      'Identified user telemetry',
      'Internal workflow input telemetry',
      'Workflow funnel tracking',
      'Comprehension events',
      'Telemetry covers upstream commands',
      'Accepted archive telemetry gap',
    ]) {
      expect(spec).toContain(`### Requirement: ${requirement}`);
    }

    expect(spec).toContain('OPENSPEC_TELEMETRY_USER');
    expect(spec).toContain('canonical editor value `devin`');
  });

  it('does not retain upstream anonymous telemetry requirements or controls', () => {
    const spec = fs.readFileSync(TELEMETRY_SPEC, 'utf-8');

    for (const removed of [
      '### Requirement: Environment variable opt-out',
      '### Requirement: CI environment auto-disable',
      '### Requirement: First-run telemetry notice',
      '### Requirement: Anonymous user identification',
      'telemetry.enabled',
      'edge.openspec.dev',
      'OPENSPEC_TELEMETRY=0',
      'DO_NOT_TRACK',
      'anonymousId',
      'noticeSeen',
    ]) {
      expect(spec).not.toContain(removed);
    }
  });
});
