import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { resolveBackendSrcPath } from '../../../core/config/paths';
import { ValidationError } from '../../../core/errors';
import { AGENT_OUTPUT_CONTRACTS, AGENT_TEAMS, agentDefinitionFrontmatterSchema, type AgentDefinition } from '../../../contracts/playbook';
import { assertWithinTeamCeiling } from '../agentPermissions';
import { parseFrontmatterDocument } from './frontmatter';
import { skillPackIds } from './skills';

const AGENTS_DIR = resolveBackendSrcPath('workforce', 'agents');

export function loadAgentFile(filePath: string): AgentDefinition {
  const raw = readFileSync(filePath, 'utf-8');
  const { frontmatter, body } = parseFrontmatterDocument(raw, filePath);
  const parsed = agentDefinitionFrontmatterSchema.safeParse(frontmatter);
  if (!parsed.success) {
    throw new ValidationError(
      `${filePath}: invalid agent frontmatter — ${z.prettifyError(parsed.error)}`,
    );
  }
  if (body.length === 0) {
    throw new ValidationError(`${filePath}: agent markdown must have a non-empty system prompt body`);
  }
  const output = parsed.data.output;
  if (output) {
    const contractTools: readonly string[] = AGENT_OUTPUT_CONTRACTS[output];
    if (!contractTools.some((t) => parsed.data.tools.includes(t))) {
      throw new ValidationError(`${filePath}: output '${output}' needs one of [${contractTools.join(', ')}] in tools`);
    }
  }
  const definition = { frontmatter: parsed.data, systemPrompt: body, sourcePath: filePath };
  assertWithinTeamCeiling(definition);
  return definition;
}

function listMarkdownFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => join(dir, entry.name));
}

/** Loads and validates every `agents/<team>/*.md` file; a single invalid file fails boot (§4). */
export function loadAllAgentDefinitions(): Map<string, AgentDefinition> {
  const byName = new Map<string, AgentDefinition>();
  for (const team of AGENT_TEAMS) {
    const teamDir = join(AGENTS_DIR, team);
    let files: string[];
    try {
      files = listMarkdownFiles(teamDir);
    } catch {
      continue;
    }
    for (const filePath of files) {
      const def = loadAgentFile(filePath);
      if (def.frontmatter.team !== team) {
        throw new ValidationError(
          `${filePath}: frontmatter team '${def.frontmatter.team}' does not match its directory '${team}'`,
        );
      }
      const unknownSkills = def.frontmatter.skills.filter((id) => !skillPackIds().includes(id));
      if (unknownSkills.length > 0) {
        throw new ValidationError(`${filePath}: unknown skill pack(s) ${unknownSkills.join(', ')}`);
      }
      if (byName.has(def.frontmatter.name)) {
        throw new ValidationError(`Duplicate agent name '${def.frontmatter.name}'`);
      }
      byName.set(def.frontmatter.name, def);
    }
  }
  return byName;
}

export function getAgentDefinition(definitions: ReadonlyMap<string, AgentDefinition>, name: string): AgentDefinition {
  const def = definitions.get(name);
  if (!def) {
    throw new ValidationError(`Unknown agent '${name}'`);
  }
  return def;
}

let cached: ReadonlyMap<string, AgentDefinition> | null = null;

/** The shipped agent catalog, validated once per process and reused. */
export function shippedAgents(): ReadonlyMap<string, AgentDefinition> {
  cached ??= loadAllAgentDefinitions();
  return cached;
}

/** One shipped agent; with `stage`, it must also run at that stage. */
export function requireAgent(name: string, stage?: AgentDefinition['frontmatter']['stage']): AgentDefinition {
  const definition = getAgentDefinition(shippedAgents(), name);
  if (stage && definition.frontmatter.stage !== stage) {
    throw new ValidationError(`'${name}' is a ${definition.frontmatter.stage}-stage agent, not ${stage}`);
  }
  return definition;
}
