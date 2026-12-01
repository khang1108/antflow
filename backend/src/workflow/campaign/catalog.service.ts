import { readFileSync } from 'node:fs';
import type { AgentDefinition, PlaybookDefinition } from '../../contracts/playbook';
import { loadAllAgentDefinitions } from '../../workforce/harness/definitions/agents';
import { loadAllPlaybookDefinitions } from '../../workforce/harness/definitions/playbooks';

/**
 * Plan 6.12: read-only catalogs of the agents and playbooks the engine ships (design §3.3, §5).
 * Agent `tools:` are requests, shown as such; what an agent may actually call is its owner
 * worker's effective IAM grants, checked at run time.
 */

export interface AgentCatalogEntry {
  name: string;
  team: AgentDefinition['frontmatter']['team'];
  ownerWorker: string;
  effort: AgentDefinition['frontmatter']['effort'];
  stage: AgentDefinition['frontmatter']['stage'];
  requestedTools: string[];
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

let agentsCache: Map<string, AgentDefinition> | undefined;
let playbooksCache: Map<string, PlaybookDefinition> | undefined;

export function agentCatalog(): AgentCatalogEntry[] {
  agentsCache ??= loadAllAgentDefinitions();
  return [...agentsCache.values()]
    .map(({ frontmatter: f, systemPrompt }) => ({
      name: f.name,
      team: f.team,
      ownerWorker: f.owner_worker,
      effort: f.effort,
      stage: f.stage,
      requestedTools: [...f.tools],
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
