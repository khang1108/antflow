import { parse as parseYaml } from 'yaml';
import { ValidationError } from '../../../core/errors';

const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

export interface ParsedFrontmatterDocument {
  frontmatter: unknown;
  body: string;
}

/**
 * Splits a `---\n<yaml>\n---\n<body>` markdown file into its raw frontmatter object and prose
 * body. Used by the agent/playbook/skill loaders (design §4) — the YAML-frontmatter convention,
 * not the old heading-only `# Skill Pack: X` format in `harness/skills/`.
 */
export function parseFrontmatterDocument(raw: string, sourcePath: string): ParsedFrontmatterDocument {
  const match = FRONTMATTER_PATTERN.exec(raw);
  if (!match) {
    throw new ValidationError(
      `${sourcePath}: expected a YAML frontmatter block ("---\\n<yaml>\\n---\\n") at the top of the file`,
    );
  }
  const [, yamlBlock = '', body = ''] = match;
  let frontmatter: unknown;
  try {
    frontmatter = parseYaml(yamlBlock);
  } catch (err) {
    throw new ValidationError(
      `${sourcePath}: invalid YAML frontmatter — ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return { frontmatter, body: body.trim() };
}
