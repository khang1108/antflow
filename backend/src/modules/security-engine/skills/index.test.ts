import { describe, expect, it } from 'vitest';
import { NotFoundError } from '../../../core/errors';
import { isSkillPackId, loadSkillPack, loadSkillPacks, SKILL_PACK_IDS } from './index';

describe('skills registry', () => {
  it('lists exactly the pluggable skill packs (3 from v4.2 + prototype-pollution for v5.0)', () => {
    expect(SKILL_PACK_IDS).toEqual([
      'owasp-deep',
      'fintech-superapp-tt77',
      'anti-scam-patterns',
      'prototype-pollution',
    ]);
  });

  it('loads each skill pack as non-empty markdown', () => {
    for (const id of SKILL_PACK_IDS) {
      const content = loadSkillPack(id);
      expect(content.length).toBeGreaterThan(100);
      expect(content.startsWith('# Skill Pack:')).toBe(true);
    }
  });

  it('rejects an unknown skill pack id', () => {
    expect(() => loadSkillPack('not-a-real-pack')).toThrow(NotFoundError);
  });

  it('isSkillPackId narrows correctly', () => {
    expect(isSkillPackId('owasp-deep')).toBe(true);
    expect(isSkillPackId('bogus')).toBe(false);
  });

  it('loadSkillPacks loads several in order', () => {
    const contents = loadSkillPacks(['owasp-deep', 'anti-scam-patterns']);
    expect(contents).toHaveLength(2);
    expect(contents[0]).toContain('OWASP Deep');
    expect(contents[1]).toContain('Anti-Scam Patterns');
  });
});
