import { readFileSync } from 'node:fs';
import type { AgentDefinition, PlaybookDefinition } from '../../contracts/playbook';
import { shippedAgents } from '../../workforce/harness/definitions/agents';
import { loadAllPlaybookDefinitions } from '../../workforce/harness/definitions/playbooks';

/**
 * Plan 6.12: read-only catalogs of the agents and playbooks the engine ships (design §3.3, §5).
 * An agent's `tools` is its allowlist, bounded by its team's ceiling (agentPermissions.ts).
 */

export interface AgentCatalogEntry {
  name: string;
  team: AgentDefinition['frontmatter']['team'];
  effort: AgentDefinition['frontmatter']['effort'];
  stage: AgentDefinition['frontmatter']['stage'];
  tools: string[];
  skills: string[];
  playbooks: string[];
  maxSteps: number;
  output: string | null;
  systemPrompt: string;
}

export interface PlaybookCatalogEntry {
  id: string;
  shippedVersion: number;
  frontmatter: PlaybookDefinition['frontmatter'];
  body: string;
  /** The shipped file verbatim: the starting point of an org edit (design §10 row 5). */
  markdown: string;
}

let playbooksCache: Map<string, PlaybookDefinition> | undefined;

export function agentCatalog(): AgentCatalogEntry[] {
  return [...shippedAgents().values()]
    .map(({ frontmatter: f, systemPrompt }) => ({
      name: f.name,
      team: f.team,
      effort: f.effort,
      stage: f.stage,
      tools: [...f.tools],
      skills: [...f.skills],
      playbooks: [...f.playbooks],
      maxSteps: f.max_steps,
      output: f.output ?? null,
      systemPrompt,
    }))
    .sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name));
}

export function shippedPlaybooks(): ReadonlyMap<string, PlaybookDefinition> {
  playbooksCache ??= loadAllPlaybookDefinitions();
  return playbooksCache;
}

export function playbookCatalog(): PlaybookCatalogEntry[] {
  return [...shippedPlaybooks().values()]
    .map((p) => ({
      id: p.frontmatter.id,
      shippedVersion: p.frontmatter.version,
      frontmatter: p.frontmatter,
      body: p.body,
      markdown: readFileSync(p.sourcePath, 'utf-8'),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
