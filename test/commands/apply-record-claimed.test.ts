import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import { runCLI } from '../helpers/run-cli.js';
import { VALID_PLAN_MD } from '../helpers/comprehension-pass.js';

const SPEC_MD = `## ADDED Requirements

### Requirement: Feature A
The system SHALL do A.

#### Scenario: A works
- **WHEN** user triggers A
- **THEN** A happens
`;

describe('instructions apply --record-comprehension-pass --claimed', () => {
  let tempDir: string;
  let changesDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-claimed-pass-'));
    changesDir = path.join(tempDir, 'openspec', 'changes');
    await fs.mkdir(changesDir, { recursive: true });
  });

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  async function createFixtureChange(changeName: string): Promise<string> {
    const changeDir = path.join(changesDir, changeName);
    await fs.mkdir(path.join(changeDir, 'specs'), { recursive: true });
    await fs.writeFile(
      path.join(changeDir, 'proposal.md'),
      '## Why\nTest proposal content that is long enough.\n\n## What Changes\n- **test:** Something'
    );
    await fs.writeFile(path.join(changeDir, 'plan.md'), VALID_PLAN_MD);
    await fs.writeFile(path.join(changeDir, 'tasks.md'), '## Tasks\n- [ ] Task 1');
    await fs.writeFile(path.join(changeDir, 'specs', 'test-spec.md'), SPEC_MD);
    return changeDir;
  }

  const recordArgs = (changeName: string, extra: string[] = []) => [
    'instructions',
    'apply',
    '--change',
    changeName,
    '--record-comprehension-pass',
    '--score',
    '90',
    '--attempt',
    '1',
    '--question-count',
    '5',
    '--json',
    ...extra,
  ];

  it('rejects an agent caller without --claimed', async () => {
    await createFixtureChange('agent-change');

    const result = await runCLI(recordArgs('agent-change'), {
      cwd: tempDir,
      env: { DEVIN_SESSION_ID: 'test-session' },
    });

    expect(result.exitCode).toBe(1);
    const output = result.stdout + result.stderr;
    expect(output).toContain('comprehension_pass_must_be_human');
  });

  it('records an agent-claimed pass with --claimed', async () => {
    const changeDir = await createFixtureChange('claimed-change');

    const result = await runCLI(recordArgs('claimed-change', ['--claimed']), {
      cwd: tempDir,
      env: { DEVIN_SESSION_ID: 'test-session' },
    });

    expect(result.exitCode).toBe(0);
    const json = JSON.parse(result.stdout);
    expect(json.recorded).toBe(true);
    expect(json.comprehensionPass.verified).toBe(false);
    expect(json.comprehensionPass.recorded_by).toBe('devin');

    const passFile = await fs.readFile(path.join(changeDir, '.comprehension-pass.yaml'), 'utf-8');
    expect(passFile).toContain('verified: false');
    expect(passFile).toContain('recorded_by: devin');
  });

  it('stamps verified: true for unflagged non-agent callers', async () => {
    const changeDir = await createFixtureChange('human-change');

    const result = await runCLI(recordArgs('human-change'), { cwd: tempDir });

    expect(result.exitCode).toBe(0);
    const json = JSON.parse(result.stdout);
    expect(json.recorded).toBe(true);
    expect(json.comprehensionPass.verified).toBe(true);

    const passFile = await fs.readFile(path.join(changeDir, '.comprehension-pass.yaml'), 'utf-8');
    expect(passFile).toContain('verified: true');
  });

  it('still rejects a below-threshold claimed score', async () => {
    await createFixtureChange('low-score-change');

    const result = await runCLI(
      [
        'instructions',
        'apply',
        '--change',
        'low-score-change',
        '--record-comprehension-pass',
        '--score',
        '50',
        '--attempt',
        '1',
        '--question-count',
        '5',
        '--claimed',
        '--json',
      ],
      { cwd: tempDir, env: { DEVIN_SESSION_ID: 'test-session' } }
    );

    expect(result.exitCode).not.toBe(0);
    const output = result.stdout + result.stderr;
    expect(output).toContain('below the');
  });
});
