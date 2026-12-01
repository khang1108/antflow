import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { resolveBackendSrcPath } from '../../../core/config/paths';
import { ValidationError } from '../../../core/errors';
import { playbookFrontmatterSchema, type PlaybookDefinition } from '../../../contracts/playbook';
import { parseFrontmatterDocument } from './frontmatter';

const PLAYBOOKS_DIR = resolveBackendSrcPath('workforce', 'playbooks');

export function loadPlaybookFile(filePath: string): PlaybookDefinition {
  return parsePlaybookMarkdown(readFileSync(filePath, 'utf-8'), filePath);
}

/** Same validation as a shipped file; used for org-edited playbook versions (§10 row 5). */
export function parsePlaybookMarkdown(raw: string, filePath: string): PlaybookDefinition {
  const { frontmatter, body } = parseFrontmatterDocument(raw, filePath);
  const parsed = playbookFrontmatterSchema.safeParse(frontmatter);
  if (!parsed.success) {
    throw new ValidationError(
      `${filePath}: invalid playbook frontmatter — ${z.prettifyError(parsed.error)}`,
    );
  }
  if (body.length === 0) {
    throw new ValidationError(`${filePath}: playbook markdown must have a non-empty prose body`);
  }
  return { frontmatter: parsed.data, body, sourcePath: filePath };
}

/** Loads and validates every `playbooks/*.playbook.md` file; a single invalid file fails boot (§4). */
export function loadAllPlaybookDefinitions(): Map<string, PlaybookDefinition> {
  let files: string[];
  try {
    files = readdirSync(PLAYBOOKS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.playbook.md'))
      .map((entry) => join(PLAYBOOKS_DIR, entry.name));
  } catch {
    return new Map();
  }
  const byId = new Map<string, PlaybookDefinition>();
  for (const filePath of files) {
    const def = loadPlaybookFile(filePath);
    if (byId.has(def.frontmatter.id)) {
      throw new ValidationError(`Duplicate playbook id '${def.frontmatter.id}'`);
    }
    byId.set(def.frontmatter.id, def);
  }
  return byId;
}

export function getPlaybookDefinition(
  definitions: ReadonlyMap<string, PlaybookDefinition>,
  id: string,
): PlaybookDefinition {
  const def = definitions.get(id);
  if (!def) {
    throw new ValidationError(`Unknown playbook '${id}'`);
  }
  return def;
}
