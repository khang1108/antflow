import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { resolveBackendSrcPath } from '../../../core/config/paths';
import { NotFoundError, ValidationError } from '../../../core/errors';
import { skillPackFrontmatterSchema, type SkillPackDefinition } from '../../../contracts/playbook';
import { parseFrontmatterDocument } from './frontmatter';

/**
 * The one skill-pack registry (design §4): `workforce/skills/<id>/SKILL.md`, YAML frontmatter +
 * markdown body. Worker profiles, the `load_skill` tool and the UI catalog all read from here.
 */
const SKILLS_DIR = resolveBackendSrcPath('workforce', 'skills');

export function loadSkillFile(filePath: string): SkillPackDefinition {
  const raw = readFileSync(filePath, 'utf-8');
  const { frontmatter, body } = parseFrontmatterDocument(raw, filePath);
  const parsed = skillPackFrontmatterSchema.safeParse(frontmatter);
  if (!parsed.success) {
    throw new ValidationError(
      `${filePath}: invalid skill frontmatter — ${z.prettifyError(parsed.error)}`,
    );
  }
  if (body.length === 0) {
    throw new ValidationError(`${filePath}: skill markdown must have a non-empty body`);
  }
  return { frontmatter: parsed.data, body, sourcePath: filePath };
}

/** Loads and validates every `skills/<id>/SKILL.md` file; a single invalid file fails boot (§4). */
export function loadAllSkillPackDefinitions(): Map<string, SkillPackDefinition> {
  let entries: string[];
  try {
    entries = readdirSync(SKILLS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(SKILLS_DIR, entry.name, 'SKILL.md'));
  } catch {
    return new Map();
  }
  const byId = new Map<string, SkillPackDefinition>();
  for (const filePath of entries) {
    const def = loadSkillFile(filePath);
    if (byId.has(def.frontmatter.id)) {
      throw new ValidationError(`Duplicate skill pack id '${def.frontmatter.id}'`);
    }
    byId.set(def.frontmatter.id, def);
  }
  return byId;
}

/** A skill pack id; which ids exist is whatever `workforce/skills/` holds, validated at boot. */
export type SkillPackId = string;

let cached: Map<string, SkillPackDefinition> | null = null;
function registry(): Map<string, SkillPackDefinition> {
  cached ??= loadAllSkillPackDefinitions();
  return cached;
}

export function skillPackIds(): string[] {
  return [...registry().keys()].sort();
}

/** The pack's markdown body; an unknown id is a NotFoundError (model input reaches this). */
export function loadSkillPack(id: string): string {
  const def = registry().get(id);
  if (!def) {
    throw new NotFoundError(`Unknown skill pack '${id}' — expected one of ${skillPackIds().join(', ')}`);
  }
  return def.body;
}

export function loadSkillPacks(ids: readonly string[]): string[] {
  return ids.map((id) => loadSkillPack(id));
}

export interface SkillPackDescriptor {
  id: SkillPackId;
  label: string;
  description: string;
}

/** Catalog for the UI, straight from each pack's frontmatter. */
export function describeSkillPacks(): SkillPackDescriptor[] {
  return skillPackIds().map((id) => {
    const { frontmatter } = registry().get(id)!;
    return { id, label: frontmatter.label, description: frontmatter.description };
  });
}

/** Returns the org-approved body for a skill pack, or null to fall back to the shipped file. */
export type SkillOverrideResolver = (id: string) => Promise<string | null>;

/**
 * The skill packs an agent declares in its frontmatter (`skills:`), preloaded into its instructions
 * so every run uses the org's latest approved version (design §4, §10.2). Empty when none declared.
 */
export async function renderAgentSkills(ids: readonly string[], resolveOverride?: SkillOverrideResolver): Promise<string> {
  if (ids.length === 0) return '';
  const sections = await Promise.all(
    ids.map(async (id) => {
      const body = (resolveOverride ? await resolveOverride(id) : null) ?? loadSkillPack(id);
      return `### Skill pack: ${id}\n\n${body}`;
    }),
  );
  return `\n\n## Preloaded skill packs\n\n${sections.join('\n\n')}`;
}
