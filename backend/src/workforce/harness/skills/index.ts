import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveBackendSrcPath } from '../../../core/config/paths';
import { NotFoundError } from '../../../core/errors';

export const SKILL_PACK_IDS = [
  'owasp-deep',
  'fintech-superapp-tt77',
  'anti-scam-patterns',
  'prototype-pollution',
] as const;
export type SkillPackId = (typeof SKILL_PACK_IDS)[number];

const SKILLS_DIR = resolveBackendSrcPath('workforce', 'harness', 'skills');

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

export interface SkillPackDescriptor {
  id: SkillPackId;
  label: string;
  description: string;
}

const SKILL_PACK_HEADING = /^# Skill Pack:\s*(.+)$/;
const DESCRIPTION_MAX_CHARS = 240;

// Catalog for the UI, read from each pack's own SKILL.md so the labels stay in the repo.
// A pack without the "# Skill Pack: <label>" heading is an error, not a silent default.
export function describeSkillPacks(): SkillPackDescriptor[] {
  return SKILL_PACK_IDS.map((id) => {
    const lines = loadSkillPack(id).split('\n');
    const headingIndex = lines.findIndex((line) => SKILL_PACK_HEADING.test(line));
    const heading = lines[headingIndex]?.match(SKILL_PACK_HEADING);
    if (headingIndex < 0 || !heading) {
      throw new Error(`Skill pack '${id}' SKILL.md must start with "# Skill Pack: <label>"`);
    }
    const paragraph: string[] = [];
    for (const line of lines.slice(headingIndex + 1)) {
      if (line.trim() === '') {
        if (paragraph.length > 0) break;
        continue;
      }
      paragraph.push(line.trim());
    }
    const description = paragraph.join(' ');
    return {
      id,
      label: heading[1]!.trim(),
      description:
        description.length > DESCRIPTION_MAX_CHARS
          ? `${description.slice(0, DESCRIPTION_MAX_CHARS - 1)}…`
          : description,
    };
  });
}
