import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildPassRecord,
  fingerprintApplyArtifacts,
  fingerprintSpecFiles,
  isPassValid,
  readPassRecord,
  writePassRecord,
  checkComprehensionGate,
  recordComprehensionPass,
  ComprehensionPassError,
} from '../../../src/core/comprehension/index.js';

const DELTA_SPEC = `## ADDED Requirements

### Requirement: Feature A
The system SHALL do A.

#### Scenario: A works
- **WHEN** user triggers A
- **THEN** A happens
`;

describe('comprehension pass record', () => {
  let dir: string;
  let specPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'comp-pass-'));
    specPath = join(dir, 'feature.md');
    await writeFile(specPath, DELTA_SPEC);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('fingerprints spec files deterministically', () => {
    const fp1 = fingerprintSpecFiles([specPath]);
    const fp2 = fingerprintSpecFiles([specPath]);
    expect(fp1).toBe(fp2);
  });

  it('invalidates pass when spec content changes', async () => {
    const fp = fingerprintSpecFiles([specPath]);
    const record = buildPassRecord({
      scorePercent: 90,
      thresholdPercent: 80,
      attempt: 1,
      questionCount: 5,
      specFingerprint: fp,
    });
    writePassRecord(dir, record);

    expect(isPassValid(readPassRecord(dir), fp)).toBe(true);

    await writeFile(specPath, DELTA_SPEC + '\n# edited\n');
    const newFp = fingerprintSpecFiles([specPath]);
    expect(isPassValid(readPassRecord(dir), newFp)).toBe(false);
  });

  it('invalidates pass when tasks content changes', async () => {
    const tasksPath = join(dir, 'tasks.md');
    await writeFile(tasksPath, '- [ ] Implement feature A\n');
    const fp = fingerprintSpecFiles([specPath], tasksPath);
    const record = buildPassRecord({
      scorePercent: 90,
      thresholdPercent: 80,
      attempt: 1,
      questionCount: 5,
      specFingerprint: fp,
    });
    writePassRecord(dir, record);

    expect(isPassValid(readPassRecord(dir), fp)).toBe(true);

    await writeFile(tasksPath, '- [ ] Implement feature B\n');
    const newFp = fingerprintSpecFiles([specPath], tasksPath);
    expect(isPassValid(readPassRecord(dir), newFp)).toBe(false);
  });

  it('invalidates pass when plan content changes', async () => {
    const planPath = join(dir, 'plan.md');
    await writeFile(planPath, '## Code Map\n- src/a.ts\n');
    const fp = fingerprintApplyArtifacts({ specPaths: [specPath], planPath });
    const record = buildPassRecord({
      scorePercent: 90,
      thresholdPercent: 80,
      attempt: 1,
      questionCount: 5,
      specFingerprint: fp,
    });
    writePassRecord(dir, record);

    expect(isPassValid(readPassRecord(dir), fp)).toBe(true);

    await writeFile(planPath, '## Code Map\n- src/b.ts\n');
    const newFp = fingerprintApplyArtifacts({ specPaths: [specPath], planPath });
    expect(isPassValid(readPassRecord(dir), newFp)).toBe(false);
  });

  it('checkComprehensionGate blocks without pass', () => {
    const gate = checkComprehensionGate(dir, [specPath], null, {
      artifactPresence: { hasPlan: true, hasSpecs: true },
    });
    expect(gate.active).toBe(true);
    expect(gate.passed).toBe(false);
    expect(gate.info?.questionCount).toBeGreaterThanOrEqual(5);
    expect(gate.info?.optionsPerQuestion).toBe(3);
    expect(gate.info?.questionAllocation.plan).toBeGreaterThan(0);
  });

  it('checkComprehensionGate passes after valid record', () => {
    recordComprehensionPass({
      changeDir: dir,
      specPaths: [specPath],
      projectConfig: null,
      scorePercent: 85,
      attempt: 1,
      questionCount: 5,
    });

    const gate = checkComprehensionGate(dir, [specPath], null);
    expect(gate.active).toBe(true);
    expect(gate.passed).toBe(true);
  });

  it('recordComprehensionPass rejects score below threshold', () => {
    expect(() =>
      recordComprehensionPass({
        changeDir: dir,
        specPaths: [specPath],
        projectConfig: null,
        scorePercent: 60,
        attempt: 1,
        questionCount: 5,
      })
    ).toThrow(ComprehensionPassError);
  });

  it('round-trips verified and recorded_by attribution', async () => {
    const fp = fingerprintSpecFiles([specPath]);
    const record = buildPassRecord({
      scorePercent: 90,
      thresholdPercent: 80,
      attempt: 1,
      questionCount: 5,
      specFingerprint: fp,
      verified: false,
      recordedBy: 'devin',
    });
    writePassRecord(dir, record);

    const read = readPassRecord(dir);
    expect(read?.verified).toBe(false);
    expect(read?.recorded_by).toBe('devin');
    expect(isPassValid(read, fp)).toBe(true);
  });

  it('parses legacy records without verification fields', async () => {
    const fp = fingerprintSpecFiles([specPath]);
    const legacy = buildPassRecord({
      scorePercent: 90,
      thresholdPercent: 80,
      attempt: 1,
      questionCount: 5,
      specFingerprint: fp,
    });
    writePassRecord(dir, legacy);

    const read = readPassRecord(dir);
    expect(read?.passed).toBe(true);
    expect(read?.verified).toBeUndefined();
    expect(read?.recorded_by).toBeUndefined();
    expect(isPassValid(read, fp)).toBe(true);
  });

  it('checkComprehensionGate cannot be disabled via config', () => {
    const gate = checkComprehensionGate(dir, [specPath], {
      schema: 'spec-driven',
      // The comprehension block is ignored — the gate is mandatory.
      ...({ comprehension: { enabled: false } } as object),
    });
    expect(gate.active).toBe(true);
    expect(gate.passed).toBe(false);
  });
});
