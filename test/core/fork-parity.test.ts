import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE_WORKFLOWS } from '../../src/core/profiles.js';
import { VALID_EDITORS, normalizeEditor } from '../../src/telemetry/input.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC_DIR = path.join(REPO_ROOT, 'src');

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.ts')) yield full;
  }
}

const srcFiles = [...walk(SRC_DIR)];
const srcText = (file: string) => fs.readFileSync(file, 'utf-8');

describe('codewalla fork parity', () => {
  it('has no upstream anonymous-telemetry endpoint or config surface in src/', () => {
    for (const file of srcFiles) {
      const text = srcText(file);
      expect(text, path.relative(REPO_ROOT, file)).not.toContain('edge.openspec.dev');
      expect(text, path.relative(REPO_ROOT, file)).not.toContain('telemetry.enabled');
      expect(text, path.relative(REPO_ROOT, file)).not.toContain('noticeSeen');
      expect(text, path.relative(REPO_ROOT, file)).not.toContain('anonymousId');
    }
  });

  it('has no upstream telemetry modules left in src/telemetry', () => {
    const telemetryDir = path.join(SRC_DIR, 'telemetry');
    const names = fs.readdirSync(telemetryDir);
    expect(names).not.toContain('opt-out.ts');
    // The fork's config.ts is the CLI-state config, not upstream's anonymous
    // telemetry config: it must not read telemetry.enabled or mint anonymous ids.
    const config = srcText(path.join(telemetryDir, 'config.ts'));
    expect(config).not.toContain('anonymousId');
    expect(config).not.toContain('telemetry.enabled');
  });

  it('registers modify in the core workflow profile', () => {
    expect(CORE_WORKFLOWS).toContain('modify');
    expect([...CORE_WORKFLOWS]).toEqual([
      'propose',
      'explore',
      'modify',
      'apply',
      'update',
      'sync',
      'archive',
    ]);
  });

  it('canonicalizes the devin editor and accepts legacy windsurf', () => {
    expect(VALID_EDITORS).toContain('devin');
    expect(VALID_EDITORS).not.toContain('windsurf');
    expect(normalizeEditor('devin')).toBe('devin');
    expect(normalizeEditor('windsurf')).toBe('devin');
    expect(normalizeEditor('Windsurf')).toBe('devin');
  });

  it('ships the Codewalla package identity', () => {
    const pkg = JSON.parse(srcText(path.join(REPO_ROOT, 'package.json')));
    expect(pkg.name).toBe('@codewalla_india/openspec');
    expect(pkg.repository.url).toBe('https://github.com/codewalla-engineering/OpenSpec');
  });
});
