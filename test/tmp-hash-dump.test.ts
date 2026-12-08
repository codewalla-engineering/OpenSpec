import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { it } from 'vitest';
import * as st from '../src/core/templates/skill-templates.js';
import { generateSkillFiles, getSkillTemplates } from '../src/core/shared/skill-generation.js';

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([l], [r]) => l.localeCompare(r))
      .map(([k, i]) => `${JSON.stringify(k)}:${stableStringify(i)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}
const hash = (v: string) => createHash('sha256').update(v).digest('hex');

it('dump', () => {
  const names = Object.keys(st).filter(k => k.startsWith('get') && k.endsWith('Template'));
  const fnHashes: Record<string,string> = {};
  for (const n of names.sort()) {
    const fn = (st as any)[n];
    if (typeof fn === 'function') fnHashes[n] = hash(stableStringify(fn()));
  }
  const skillHashes: Record<string,string> = {};
  for (const { template, dirName, workflowId } of getSkillTemplates()) {
    if (workflowId === 'router' || dirName === 'openspec') continue;
    // router handled separately below
  }
  // build factory map like the test does, plus modify
  const factories: Record<string, any> = {
    'openspec-explore': st.getExploreSkillTemplate,
    'openspec-new-change': st.getNewChangeSkillTemplate,
    'openspec-continue-change': st.getContinueChangeSkillTemplate,
    'openspec-modify-change': st.getModifyChangeSkillTemplate,
    'openspec-apply-change': st.getApplyChangeSkillTemplate,
    'openspec-ff-change': st.getFfChangeSkillTemplate,
    'openspec-sync-specs': st.getSyncSpecsSkillTemplate,
    'openspec-archive-change': st.getArchiveChangeSkillTemplate,
    'openspec-bulk-archive-change': st.getBulkArchiveChangeSkillTemplate,
    'openspec-verify-change': st.getVerifyChangeSkillTemplate,
    'openspec-onboard': st.getOnboardSkillTemplate,
    'openspec-propose': st.getOpsxProposeSkillTemplate,
    'openspec-update-change': st.getUpdateChangeSkillTemplate,
    'openspec': st.getRouterSkillTemplate,
  };
  for (const [d, f] of Object.entries(factories)) {
    skillHashes[d] = hash(generateSkillFiles(f(), 'PARITY-BASELINE').get('SKILL.md')!);
  }
  require('fs').writeFileSync('/tmp/fnhashes.json', JSON.stringify(fnHashes,null,1));
  require('fs').writeFileSync('/tmp/skillhashes.json', JSON.stringify(skillHashes,null,1));
});
