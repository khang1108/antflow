import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError } from '../../../core/errors';
import { loadAgentFile } from './agents';
import { loadPlaybookFile } from './playbooks';
import { loadSkillFile } from './skills';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function writeTempFile(content: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'antflow-definitions-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'fixture.md');
  writeFileSync(filePath, content, 'utf-8');
  return filePath;
}

const VALID_AGENT = `---
name: authz-prober
team: red
effort: medium
tools: [query_code_graph, sandbox_http_probe, submit_candidate]
skills: [authz-patterns]
playbooks: [api1-bola]
max_steps: 30
---
You are the authz-prober agent. Probe for BOLA/BFLA/broken-auth per the loaded playbooks.
`;

const VALID_PLAYBOOK = `---
id: api1-bola
version: 1
basis: [OWASP-API1:2023, WSTG-ATHZ-04]
applies_when:
  graphQuery: "entry_http where path has id-like param and guards non-empty"
setup: ["register principals user_a and user_b", "give each an owned object"]
matrix:
  - name: principal
    values: [owner, other_user, anonymous]
oracle_hint: "principal=other_user & object=foreign returns owner-only data or mutates it"
controls:
  - id: owner-control
    description: same request as owner must succeed
    derivation: owner_principal
  - id: anon-control
    description: same request as anonymous must be rejected
    derivation: anonymous_principal
impact: [access_mode]
---
Full BOLA playbook body with setup narrative and technique notes.
`;

const VALID_SKILL = `---
id: authz-patterns
label: Authorization Patterns
description: Techniques for probing broken object/function level authorization.
basis: [OWASP-API1:2023, OWASP-API5:2023]
---
Body describing BOLA/BFLA probing techniques.
`;

describe('agent/playbook/skill definition loaders', () => {
  it('loads a valid agent markdown file', () => {
    const def = loadAgentFile(writeTempFile(VALID_AGENT));
    expect(def.frontmatter.name).toBe('authz-prober');
    expect(def.frontmatter.team).toBe('red');
    expect(def.systemPrompt).toContain('authz-prober agent');
  });

  it('fails fast when a required agent frontmatter field is missing or legacy owner_worker is present', () => {
    const missingTeam = VALID_AGENT.replace('team: red\n', '');
    expect(() => loadAgentFile(writeTempFile(missingTeam))).toThrow(ValidationError);
    const withLegacyOwnerWorker = VALID_AGENT.replace('team: red\n', 'team: red\nowner_worker: red-team-verifier\n');
    expect(() => loadAgentFile(writeTempFile(withLegacyOwnerWorker))).toThrow(ValidationError);
  });

  it('fails fast when an agent omits effort, so it can never fall back to the provider default', () => {
    const missingEffort = VALID_AGENT.replace('effort: medium\n', '');
    expect(() => loadAgentFile(writeTempFile(missingEffort))).toThrow(ValidationError);
    const legacyTier = VALID_AGENT.replace('effort: medium\n', 'model_tier: fast\n');
    expect(() => loadAgentFile(writeTempFile(legacyTier))).toThrow(ValidationError);
  });

  it('fails fast when the frontmatter block is absent entirely', () => {
    expect(() => loadAgentFile(writeTempFile('just a plain markdown file, no frontmatter'))).toThrow(
      ValidationError,
    );
  });

  it('loads a valid playbook markdown file', () => {
    const def = loadPlaybookFile(writeTempFile(VALID_PLAYBOOK));
    expect(def.frontmatter.id).toBe('api1-bola');
    expect(def.frontmatter.controls).toHaveLength(2);
  });

  it('fails fast when a playbook has zero controls', () => {
    const noControls = VALID_PLAYBOOK.replace(
      /controls:\n(.|\n)*?impact:/,
      'controls: []\nimpact:',
    );
    expect(() => loadPlaybookFile(writeTempFile(noControls))).toThrow(ValidationError);
  });

  it('loads a valid skill pack markdown file', () => {
    const def = loadSkillFile(writeTempFile(VALID_SKILL));
    expect(def.frontmatter.id).toBe('authz-patterns');
  });

  it('fails fast when a skill pack body is empty', () => {
    const emptyBody = VALID_SKILL.replace(/\nBody describing.*\n/, '\n');
    expect(() => loadSkillFile(writeTempFile(emptyBody))).toThrow(ValidationError);
  });
});
