import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import type { RequestContext } from '../../core/context';
import type { AdvisoryDigest } from '../../contracts/incident';
import { targetManifestSchema } from '../../contracts/types';
import { toOpenVexDocument, type TriggerAssessment, type VexStatement } from '../../contracts/vex';
import { buildSecurityCodeGraph } from '../../engine/code-graph';
import type { SandboxExecutor } from '../../engine/sandbox/dockerSandbox';
import type { SecurityTargetRecord } from '../../platform/targets/targets.repository';
import { parseOsvAdvisory } from '../signals/intel/osv';
import { createAdvisoryChainService, type AdvisoryChainDeps } from './advisoryChain';
import type { TargetCampaignResult } from './targetCampaign';
import { createVexRepository } from './vex.repository';

/**
 * Design §6 invariants: every exit of the advisory chain writes exactly one VEX statement with the
 * status of the step it stopped at, and an incident exists only when the Arbiter confirmed (step 4).
 */

const tempDirs: string[] = [];
const containers: AppContainer[] = [];
afterEach(async () => {
  while (containers.length > 0) await containers.pop()!.close();
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

const RAW = {
  id: 'GHSA-chain-0001',
  summary: 'SSRF in axios',
  published: '2026-11-20T00:00:00Z',
  database_specific: { severity: 'HIGH' },
  affected: [{ package: { ecosystem: 'npm', name: 'axios' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '1.6.0' }] }] }],
};

const ROUTES_CALLING_AXIOS = `
import express from 'express';
import axios from 'axios';
const app = express();
app.post('/webhooks', async (req: any, res: any) => {
  const resp = await axios.post(req.body.url, { ok: true });
  res.json({ status: resp.status });
});
`;

async function harness(options: { routes: string; language?: 'node_ts' | 'other' }) {
  const targetsRoot = mkdtempSync(path.join(tmpdir(), 'antflow-advchain-'));
  tempDirs.push(targetsRoot);
  const targetRoot = path.join(targetsRoot, 'svc');
  mkdirSync(path.join(targetRoot, 'src'), { recursive: true });
  writeFileSync(path.join(targetRoot, 'src', 'routes.ts'), options.routes);
  const container = createContainer({ dbPath: ':memory:', targetsRoot });
  containers.push(container);
  const signed = await container.services.auth.signUp(
    { orgName: 'Chain Org', email: 'chain@org.test', displayName: 'Chain Admin', password: 'Password123!' },
    { correlationId: 'c_chain' },
  );
  const ctx: RequestContext = { orgId: signed.session.organization.id, actorId: signed.session.principal.id, correlationId: 'c_chain' };
  const manifest = targetManifestSchema.parse({
    targetId: 'svc',
    displayName: 'Svc',
    repoRef: 'https://github.com/acme/svc.git',
    runtime: { language: options.language ?? 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
    dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
  });
  const target = (await container.repositories.securityTargets.create(ctx, {
    manifest,
    ownerPrincipalId: ctx.actorId,
    nowIso: '2026-11-28T04:00:00Z',
  })) as SecurityTargetRecord;

  const vex = createVexRepository(container.dbClient);
  const enqueue = vi.fn();
  const runCampaign = vi.fn();
  const assessTrigger = vi.fn<(...args: unknown[]) => Promise<TriggerAssessment | null>>();
  const core = parseOsvAdvisory(RAW);
  const digest = {
    advisoryId: core.advisoryId,
    aliases: [],
    ecosystem: 'npm',
    package: 'axios',
    affectedRanges: core.affectedRanges,
    fixedVersions: ['1.6.0'],
    vulnerableSymbols: [],
    symbolsVerified: false,
    vulnClass: 'ssrf',
    severity: 'HIGH',
    publishedAt: core.publishedAt,
    summary: core.summary,
  } as unknown as AdvisoryDigest;

  const deps = {
    vex,
    advisories: { setDigest: vi.fn(async () => undefined), updateStatus: vi.fn(async () => undefined) },
    incidents: container.services.incidents,
    pipeline: { enqueue },
    workers: container.services.workers,
    targets: container.repositories.securityTargets,
    capabilityGrantRepository: container.repositories.capabilityGrants,
    auditRepository: container.repositories.audits,
    clock: container.security.clock,
    targetsRoot,
    worktreesRoot: path.join(targetsRoot, '.wt'),
    sandbox: { checkHealth: async () => ({ status: 'ok' }), run: async () => { throw new Error('unused'); } } as unknown as SandboxExecutor,
    buildDigest: async () => ({ digest, intelMode: 'fallback_no_grant' as const, analystId: 'w', unverifiedSymbols: 0 }),
    buildGraph: async () => buildSecurityCodeGraph({ workspaceRoot: targetRoot, targetId: 'svc', auditScope: 'full_service' }),
    fetchFixCommits: async () => [],
    assessTrigger,
    runCampaign,
    prepareWorkspace: () => ({ appRoot: targetRoot, headCommit: 'abc', cleanup: () => undefined }),
  } as unknown as AdvisoryChainDeps;
  const chain = createAdvisoryChainService(deps);
  const exposure = { affected: true as const, package: 'axios', affectedRanges: ['<1.6.0'], resolvedVersion: '1.5.0', lockfilePath: 'package-lock.json' };

  async function run(): Promise<VexStatement> {
    expect(chain.start(ctx, { target, targetRoot, core, rawAdvisory: RAW, exposure })).toBe(true);
    await chain.idle();
    const statements = await vex.list(ctx.orgId, { targetId: 'svc' });
    expect(statements).toHaveLength(1);
    return statements[0]!;
  }
  return { container, ctx, target, core, chain, vex, run, runCampaign, assessTrigger, enqueue };
}

describe('Advisory chain (design §6) — one VEX statement per exit, incident only on Arbiter confirmation', () => {
  it('step 1 negative writes not_present', async () => {
    const h = await harness({ routes: ROUTES_CALLING_AXIOS });
    await h.chain.recordNotPresent(h.ctx, { target: h.target, core: h.core, reason: 'axios@1.7.0 is outside every affected range' });
    const [statement] = await h.vex.list(h.ctx.orgId);
    expect(statement).toMatchObject({ status: 'not_present', incidentId: null });
    expect(statement!.evidence.map((e) => e.step)).toEqual([1]);
  });

  it('an ungraphable runtime stops at under_investigation, never a negative claim', async () => {
    const h = await harness({ routes: ROUTES_CALLING_AXIOS, language: 'other' });
    const statement = await h.run();
    expect(statement.status).toBe('under_investigation');
    expect(h.assessTrigger).not.toHaveBeenCalled();
  });

  it('step 2 negative writes present_not_reachable and never asks the analyst', async () => {
    const h = await harness({ routes: `export const unused = 1;\n` });
    const statement = await h.run();
    expect(statement.status).toBe('present_not_reachable');
    expect(statement.evidence.map((e) => e.step)).toEqual([1, 2]);
    expect(h.assessTrigger).not.toHaveBeenCalled();
    expect(await h.container.services.incidents.list(h.ctx)).toHaveLength(0);
  });

  it('step 3 negative writes reachable_not_triggerable and runs no campaign', async () => {
    const h = await harness({ routes: ROUTES_CALLING_AXIOS });
    h.assessTrigger.mockResolvedValue({
      triggerable: false,
      condition: 'url must be absolute and attacker-chosen',
      carrier: 'none: the url is a constant',
      observableImpact: '',
      evidence: ['src/routes.ts:6'],
    });
    const statement = await h.run();
    expect(statement.status).toBe('reachable_not_triggerable');
    expect(statement.evidence.map((e) => e.step)).toEqual([1, 2, 3]);
    expect(h.runCampaign).not.toHaveBeenCalled();
    expect(await h.container.services.incidents.list(h.ctx)).toHaveLength(0);
  });

  it('a campaign the Arbiter does not confirm stays under_investigation with no incident', async () => {
    const h = await harness({ routes: ROUTES_CALLING_AXIOS });
    h.assessTrigger.mockResolvedValue(null);
    h.runCampaign.mockResolvedValue({ confirmed: [], campaign: { id: 'camp_1', status: 'completed' }, summary: 'nothing confirmed' } as unknown as TargetCampaignResult);
    const statement = await h.run();
    expect(statement).toMatchObject({ status: 'under_investigation', campaignId: 'camp_1', incidentId: null });
    expect(await h.container.services.incidents.list(h.ctx)).toHaveLength(0);
  });

  it('an Arbiter-confirmed candidate opens one cve incident carrying it, and the VEX says exploitable', async () => {
    const h = await harness({ routes: ROUTES_CALLING_AXIOS });
    h.assessTrigger.mockResolvedValue({ triggerable: true, condition: 'attacker url', carrier: 'POST /webhooks body.url', observableImpact: 'outbound call', evidence: [] });
    h.runCampaign.mockResolvedValue({
      confirmed: [{ candidate: { id: 'cand_1', title: 'SSRF via /webhooks' } }],
      campaign: { id: 'camp_2', status: 'completed' },
      summary: 'confirmed',
    } as unknown as TargetCampaignResult);
    const statement = await h.run();
    const incidents = await h.container.services.incidents.list(h.ctx);
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({ source: 'cve', advisoryId: 'GHSA-chain-0001', status: 'received' });
    expect(incidents[0]!.detail.campaignCandidate).toEqual({ campaignId: 'camp_2', candidateId: 'cand_1' });
    expect(incidents[0]!.detail.exposure?.reachablePaths.length).toBeGreaterThan(0);
    expect(statement).toMatchObject({ status: 'exploitable', incidentId: incidents[0]!.id, campaignId: 'camp_2' });
    expect(h.enqueue).toHaveBeenCalledWith(h.ctx.orgId, incidents[0]!.id);
  });
});

describe('OpenVEX export', () => {
  const base = {
    id: 'vex_1',
    targetId: 'svc',
    advisoryId: 'GHSA-x',
    aliases: [],
    package: 'axios',
    status: 'present_not_reachable' as const,
    evidence: [{ step: 1 as const, question: 'installed' as const, package: 'axios', resolvedVersion: '1.5.0', lockfilePath: 'package-lock.json', affectedRanges: [], detail: 'installed' }],
    campaignId: null,
    incidentId: null,
    reviewNote: null,
    createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:00:00Z',
  };

  it('exports an unreviewed negative statement as under_investigation, a reviewed one as not_affected with its justification', () => {
    const doc = toOpenVexDocument({
      documentId: 'urn:test',
      author: 'test',
      timestamp: '2026-11-29T00:00:00Z',
      statements: [
        { ...base, reviewedBy: null, reviewedAt: null },
        { ...base, id: 'vex_2', advisoryId: 'GHSA-y', reviewedBy: 'usr_1', reviewedAt: '2026-11-28T01:00:00Z' },
      ],
    }) as { statements: Array<{ status: string; justification?: string }> };
    expect(doc.statements[0]).toMatchObject({ status: 'under_investigation' });
    expect(doc.statements[0]!.justification).toBeUndefined();
    expect(doc.statements[1]).toMatchObject({ status: 'not_affected', justification: 'vulnerable_code_not_in_execute_path' });
  });
});
