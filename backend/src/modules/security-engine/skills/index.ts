import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NotFoundError } from '../../../core/errors';

export const SKILL_PACK_IDS = [
  'owasp-deep',
  'fintech-superapp-tt77',
  'anti-scam-patterns',
  'prototype-pollution',
] as const;
export type SkillPackId = (typeof SKILL_PACK_IDS)[number];

const SKILLS_DIR = dirname(fileURLToPath(import.meta.url));

export function isSkillPackId(value: string): value is SkillPackId {
  return (SKILL_PACK_IDS as readonly string[]).includes(value);
}

export function loadSkillPack(id: string): string {
  if (!isSkillPackId(id)) {
    throw new NotFoundError(
      `Unknown skill pack '${id}' — expected one of ${SKILL_PACK_IDS.join(', ')}`,
    );
  }
  return readFileSync(join(SKILLS_DIR, id, 'SKILL.md'), 'utf-8');
}

export function loadSkillPacks(ids: readonly string[]): string[] {
  return ids.map((id) => loadSkillPack(id));
}
