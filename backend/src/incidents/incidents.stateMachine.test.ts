import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../container';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors';
import { createDatabaseClient } from '../db/client';
import {
  ENGAGEMENT_ROUND_TRANSITIONS,
  FINDING_TRANSITIONS,
  INCIDENT_TRANSITIONS,
  InvalidTransition,
  POLICY_TRANSITIONS,
  TERMINAL_FINDING_STATUSES,
  TERMINAL_INCIDENT_STATUSES,
  TERMINAL_POLICY_STATUSES,
  TERMINAL_ROUND_STATUSES,
  assertFindingTransition,
  assertIncidentTransition,
  assertPolicyTransition,
  assertRoundTransition,
} from './incidents.stateMachine';
import type { NotificationOutboxWriter, OutboxEnqueueInput } from './incidents.service';
import type {
  EngagementRoundStatus,
  FindingStatus,
  IncidentStatus,
  PolicyStatus,
} from '../engine/contracts/incident';

const tempDirs: string[] = [];
const containers: AppContainer[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (containers.length > 0) {
    containers.pop()?.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

async function seedOrgUserAndWorker(
  container: AppContainer,
  input: { orgName: string; email: string; displayName: string },
) {
  const signedUp = await container.services.auth.signUp(
    {
      orgName: input.orgName,
      email: input.email,
      displayName: input.displayName,
      password: 'StrongPassword!123',
    },
    { userAgent: 'vitest', ipAddress: '127.0.0.1', correlationId: 'corr-seed' },
  );

  const ctx = {
    orgId: signedUp.session.organization.id,
    actorId: signedUp.session.principal.id,
    correlationId: 'corr-seed-worker',
  };

  const created = await container.services.workers.createWorker(ctx, {
    displayName: 'Incident Responder',
    roleTitle: 'Threat Intel Analyst',
    department: 'Security',
    summary: 'Handles incident response assignments',
    accentColor: 'teal',
    initialJd: {
      mission: 'Respond to security incidents deterministically.',
      responsibilities: ['Triage', 'Coordinate'],
      permittedOutcomes: ['Incident resolved'],
      capabilities: ['intel:advisory:read'],
      escalationPolicy: 'Escalate to accountable human.',
      kpis: ['MTTR'],
      policyRefs: ['docs/momo_shieldops_spec.md#5.2'],
    },
    initialGrants: [
      {
        effect: 'allow',
        actionScope: 'intel:advisory:read',
        resourceScope: 'intel:advisory:osv',
        conditions: {},
      },
    ],
  });

  await container.services.workers.transitionLifecycle(ctx, created.worker.id, {
    expectedVersion: created.worker.version,
    nextState: 'qualifying',
  });
  await container.services.workers.transitionLifecycle(ctx, created.worker.id, {
    expectedVersion: created.worker.version + 1,
    nextState: 'active',
  });

  return {
    ctx,
    org: signedUp.session.organization,
    principal: signedUp.session.principal,
    worker: created.worker,
  };
}

describe('I-1 — Incident, Finding, EngagementRound & Policy State Machines', () => {
  it('allows every declared edge and rejects every out-of-table edge with InvalidTransition', () => {
    const incidentStates = Object.keys(INCIDENT_TRANSITIONS) as IncidentStatus[];
    for (const from of incidentStates) {
      const allowed = INCIDENT_TRANSITIONS[from];
      for (const to of incidentStates) {
        if (allowed.includes(to)) {
          expect(assertIncidentTransition(from, to)).toBe(to);
        } else {
          expect(() => assertIncidentTransition(from, to)).toThrow(InvalidTransition);
        }
      }
    }
    expect(() => assertIncidentTransition('unknown_state', 'triaging')).toThrow(InvalidTransition);

    const findingStates = Object.keys(FINDING_TRANSITIONS) as FindingStatus[];
    for (const from of findingStates) {
      const allowed = FINDING_TRANSITIONS[from];
      for (const to of findingStates) {
        if (allowed.includes(to)) {
          expect(assertFindingTransition(from, to)).toBe(to);
        } else {
          expect(() => assertFindingTransition(from, to)).toThrow(InvalidTransition);
        }
      }
    }

    const roundStates = Object.keys(ENGAGEMENT_ROUND_TRANSITIONS) as EngagementRoundStatus[];
    for (const from of roundStates) {
      const allowed = ENGAGEMENT_ROUND_TRANSITIONS[from];
      for (const to of roundStates) {
        if (allowed.includes(to)) {
          expect(assertRoundTransition(from, to)).toBe(to);
        } else {
          expect(() => assertRoundTransition(from, to)).toThrow(InvalidTransition);
        }
      }
    }

    const policyStates = Object.keys(POLICY_TRANSITIONS) as PolicyStatus[];
    for (const from of policyStates) {
      const allowed = POLICY_TRANSITIONS[from];
      for (const to of policyStates) {
        if (allowed.includes(to)) {
          expect(assertPolicyTransition(from, to)).toBe(to);
        } else {
          expect(() => assertPolicyTransition(from, to)).toThrow(InvalidTransition);
        }
      }
    }
  });

  it('abandoned closes an open round without a verdict and is terminal; held/bypassed can never be rewritten to it', () => {
    for (const open of ['blue_patching', 'oracle_check', 'red_reattack'] as const) {
      expect(assertRoundTransition(open, 'abandoned')).toBe('abandoned');
    }
    for (const closed of ['held', 'bypassed'] as const) {
      expect(() => assertRoundTransition(closed, 'abandoned')).toThrow(InvalidTransition);
    }
    expect(TERMINAL_ROUND_STATUSES.has('abandoned')).toBe(true);
  });

  it('ensures terminal states have zero exits, every non-terminal incident state reaches failed/cancelled, and escalated reaches contained_remediating or resolved', () => {
    for (const terminal of TERMINAL_INCIDENT_STATUSES) {
      expect(INCIDENT_TRANSITIONS[terminal]).toEqual([]);
    }
    for (const terminal of TERMINAL_FINDING_STATUSES) {
      expect(FINDING_TRANSITIONS[terminal]).toEqual([]);
    }
    for (const terminal of TERMINAL_ROUND_STATUSES) {
      expect(ENGAGEMENT_ROUND_TRANSITIONS[terminal]).toEqual([]);
    }
    for (const terminal of TERMINAL_POLICY_STATUSES) {
      expect(POLICY_TRANSITIONS[terminal]).toEqual([]);
    }

    const allIncidentStates = Object.keys(INCIDENT_TRANSITIONS) as IncidentStatus[];
    const nonTerminal = allIncidentStates.filter((s) => !TERMINAL_INCIDENT_STATUSES.has(s));
    for (const state of nonTerminal) {
      expect(assertIncidentTransition(state, 'failed')).toBe('failed');
      expect(assertIncidentTransition(state, 'cancelled')).toBe('cancelled');
    }

    expect(assertIncidentTransition('escalated', 'contained_remediating')).toBe(
      'contained_remediating',
    );
    expect(assertIncidentTransition('escalated', 'resolved')).toBe('resolved');
  });

  it('matches the spec §5.2 incident diagram edge-for-edge (not just the table against itself)', () => {
    // Transcribed by hand from docs/diagrams/src/incident-states.dot, plus the diagram note
    // "every non-terminal state can go to failed or cancelled". Any drift in either direction fails.
    const specEdges: Record<IncidentStatus, readonly IncidentStatus[]> = {
      received: ['triaging'],
      triaging: ['not_affected', 'not_reachable', 'unsupported_runtime', 'exploiting'],
      exploiting: ['not_exploitable', 'contained_remediating'],
      contained_remediating: ['rolling_out', 'pr_opened', 'awaiting_approval', 'escalated'],
      rolling_out: ['contained_remediating'],
      awaiting_approval: ['pr_opened', 'escalated'],
      pr_opened: ['resolved', 'escalated'],
      escalated: ['contained_remediating', 'resolved'],
      not_affected: [],
      not_reachable: [],
      unsupported_runtime: [],
      not_exploitable: [],
      resolved: [],
      failed: [],
      cancelled: [],
    };
    const states = Object.keys(specEdges) as IncidentStatus[];
    expect(new Set(Object.keys(INCIDENT_TRANSITIONS))).toEqual(new Set(states));
    for (const from of states) {
      const terminal = specEdges[from].length === 0;
      const expected = new Set<IncidentStatus>(
        terminal ? [] : [...specEdges[from], 'failed', 'cancelled'],
      );
      for (const to of states) {
        if (expected.has(to)) {
          expect(assertIncidentTransition(from, to)).toBe(to);
        } else {
          expect(() => assertIncidentTransition(from, to)).toThrow(InvalidTransition);
        }
      }
    }
  });

  it('P-1: the staging canary path returns to contained_remediating and never reaches resolved directly', () => {
    expect(assertIncidentTransition('contained_remediating', 'rolling_out')).toBe('rolling_out');
    // Pass or fail, containment stays on and the human gate (Draft PR merge) is still ahead.
    expect(assertIncidentTransition('rolling_out', 'contained_remediating')).toBe('contained_remediating');
    expect(() => assertIncidentTransition('rolling_out', 'resolved')).toThrow(InvalidTransition);
    expect(() => assertIncidentTransition('rolling_out', 'pr_opened')).toThrow(InvalidTransition);

    expect(assertFindingTransition('verified', 'rolling_out')).toBe('rolling_out');
    expect(assertFindingTransition('rolling_out', 'verified')).toBe('verified');
    expect(assertFindingTransition('rolling_out', 'reverted')).toBe('reverted');
    expect(() => assertFindingTransition('rolling_out', 'merged')).toThrow(InvalidTransition);
    expect(() => assertFindingTransition('rolling_out', 'published')).toThrow(InvalidTransition);
    expect(() => assertFindingTransition('reverted', 'rolling_out')).toThrow(InvalidTransition);
    expect(() => assertFindingTransition('reverted', 'merged')).toThrow(InvalidTransition);
  });
});

describe('B2 — Migration 0008 & IncidentService SQLite Persistence', () => {
  it('applies migration 0008 cleanly on an empty DB and upgrades an existing pre-0008 DB idempotently', () => {
    const emptyDir = createTempDir('antflow-mig-empty-');
    const emptyClient = createDatabaseClient(path.join(emptyDir, 'empty.db'));
    const emptyTables = emptyClient.raw
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as Array<{ name: string }>;
    const tableNames = new Set(emptyTables.map((t) => t.name));

    for (const expectedTable of [
      'security_targets',
      'security_advisories',
      'security_incidents',
      'security_findings',
      'engagement_rounds',
      'variant_results',
      'remediation_policies',
      'notification_outbox',
    ]) {
      expect(tableNames.has(expectedTable)).toBe(true);
    }
    emptyClient.close();

    // Simulate an existing DB that had 0001..0007 applied before 0008 existed
    const upgradeDir = createTempDir('antflow-mig-upgrade-');
    const pre0008Dir = path.join(upgradeDir, 'pre-migrations');
    mkdirSync(pre0008Dir, { recursive: true });
    const fullMigrationsDir = path.resolve(process.cwd(), 'src/db/migrations');
    for (const file of readdirSync(fullMigrationsDir)) {
      if (file.endsWith('.sql') && file < '0008_') {
        copyFileSync(path.join(fullMigrationsDir, file), path.join(pre0008Dir, file));
      }
    }

    const upgradeDbPath = path.join(upgradeDir, 'existing.db');
    const preClient = createDatabaseClient(upgradeDbPath, pre0008Dir);
    preClient.raw
      .prepare('INSERT INTO organizations (id, name, slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('org_legacy', 'Legacy Org', 'legacy-org', '2026-11-20T00:00:00.000Z', '2026-11-20T00:00:00.000Z');
    preClient.close();

    const upgradedClient = createDatabaseClient(upgradeDbPath);
    const orgRow = upgradedClient.raw
      .prepare('SELECT name FROM organizations WHERE id = ?')
      .get('org_legacy') as { name: string } | undefined;
    expect(orgRow?.name).toBe('Legacy Org');

    const applied0008 = upgradedClient.raw
      .prepare('SELECT id FROM _migrations WHERE id = ?')
      .get('0008_security_incidents.sql') as { id: string } | undefined;
    expect(applied0008?.id).toBe('0008_security_incidents.sql');
    upgradedClient.close();
  });

  it('opens an incident with Assignment + WorkSession + audit + runtime event, rejects invalid transitions atomically, and persists artifacts/findings/rounds', async () => {
    const outboxCalls: Array<{ orgId: string; input: OutboxEnqueueInput }> = [];
    let failOutbox = false;
    const recordingOutbox: NotificationOutboxWriter = {
      async enqueue(ctx, input) {
        if (failOutbox) {
          throw new Error('simulated outbox failure');
        }
        outboxCalls.push({ orgId: ctx.orgId, input });
      },
    };

    const container = createContainer({ dbPath: ':memory:', outboxWriter: recordingOutbox });
    containers.push(container);

    const orgA = await seedOrgUserAndWorker(container, {
      orgName: 'MoMo Fintech',
      email: 'sec@momo.vn',
      displayName: 'Sec Lead',
    });
    const orgB = await seedOrgUserAndWorker(container, {
      orgName: 'Other Org',
      email: 'other@example.com',
      displayName: 'Other Lead',
    });

    const opened = await container.services.incidents.open(orgA.ctx, {
      source: 'cve',
      targetId: 'minibank-mobile',
      advisoryId: 'GHSA-jf85-cpcp-j695',
      accountableHumanId: orgA.principal.id,
      severity: 'HIGH',
    });

    expect(opened.status).toBe('received');
    expect(opened.containmentMode).toBe('none');
    expect(opened.assignmentId).toMatch(/^asg_/);
    expect(opened.sessionId).toMatch(/^sess_/);

    const assignment = await container.repositories.assignments.getById(
      orgA.org.id,
      opened.assignmentId,
    );
    expect(assignment?.workerId).toBe(orgA.worker.id);

    const initialEvents = await container.repositories.incidents.listRuntimeEvents(
      orgA.org.id,
      opened.sessionId,
    );
    expect(initialEvents).toHaveLength(1);
    expect(initialEvents[0]?.eventType).toBe('INCIDENT_OPENED');
    expect(initialEvents[0]?.sequenceNumber).toBe(1);

    // Invalid transition throws InvalidTransition and leaves DB completely untouched
    const auditsBeforeInvalid = await container.repositories.audits.listByOrg(orgA.org.id);
    await expect(
      container.services.incidents.transition(orgA.ctx, opened.id, 'resolved', {
        reason: 'skip everything',
      }),
    ).rejects.toThrow(InvalidTransition);

    const afterInvalid = await container.services.incidents.get(orgA.ctx, opened.id);
    expect(afterInvalid.incident.status).toBe('received');
    expect(afterInvalid.incident.version).toBe(1);
    expect(await container.repositories.audits.listByOrg(orgA.org.id)).toHaveLength(
      auditsBeforeInvalid.length,
    );
    expect(
      await container.repositories.incidents.listRuntimeEvents(orgA.org.id, opened.sessionId),
    ).toHaveLength(1);
    expect(outboxCalls).toHaveLength(0);

    // Valid transitions: received -> triaging -> exploiting -> contained_remediating
    await container.services.incidents.transition(orgA.ctx, opened.id, 'triaging', {
      reason: 'OSV exposure assessment started',
    });
    await container.services.incidents.transition(orgA.ctx, opened.id, 'exploiting', {
      reason: 'Reachable path found at PATCH /me/preferences',
    });

    // If outbox fails inside transaction, status transition rolls back completely
    failOutbox = true;
    await expect(
      container.services.incidents.transition(orgA.ctx, opened.id, 'contained_remediating', {
        reason: 'Exploit confirmed',
      }),
    ).rejects.toThrow('simulated outbox failure');
    const rolledBack = await container.services.incidents.get(orgA.ctx, opened.id);
    expect(rolledBack.incident.status).toBe('exploiting');

    // Now succeed and verify audit + outbox + runtime_event are all written together
    failOutbox = false;
    const confirmedIncident = await container.services.incidents.transition(
      orgA.ctx,
      opened.id,
      'contained_remediating',
      { reason: 'Exploit confirmed via Frozen Impact Oracle' },
    );
    expect(confirmedIncident.status).toBe('contained_remediating');
    expect(outboxCalls).toHaveLength(1);
    expect(outboxCalls[0]?.input.eventKind).toBe('exploit_confirmed');

    const eventsAfterConfirm = await container.repositories.incidents.listRuntimeEvents(
      orgA.org.id,
      opened.sessionId,
      1,
    );
    expect(eventsAfterConfirm.map((e) => e.eventType)).toContain('EXPLOIT_CONFIRMED');

    // patchDetail persists advisory digest & oracle as work_artifacts
    const script = JSON.stringify({
      probes: [{ method: 'GET', path: '/me/limits', jsonPath: '$.dailyTransferLimit', op: 'gt', value: 50000000 }],
      combinator: 'all',
    });
    const scriptSha256 = createHash('sha256').update(script, 'utf-8').digest('hex');

    const patched = await container.services.incidents.patchDetail(orgA.ctx, opened.id, {
      digest: {
        advisoryId: 'GHSA-jf85-cpcp-j695',
        aliases: ['CVE-2019-10744'],
        ecosystem: 'npm',
        package: 'lodash',
        affectedRanges: ['<4.17.12'],
        fixedVersions: ['4.17.12'],
        vulnerableSymbols: ['defaultsDeep'],
        symbolsVerified: true,
        vulnClass: 'prototype_pollution',
        severity: 'CRITICAL',
        cvss: 9.1,
        publishedAt: '2019-07-26T00:00:00.000Z',
        summary: 'Prototype pollution in lodash defaultsDeep',
      },
      oracle: {
        findingId: 'F-LODASH-1',
        script,
        scriptSha256,
        cleanResult: false,
        exploitedResult: true,
        frozenAt: '2026-11-22T12:00:00.000Z',
      },
    });
    expect(patched.incident.severity).toBe('CRITICAL');
    expect(patched.artifacts.map((a) => a.artifactType)).toEqual(
      expect.arrayContaining(['advisory_digest', 'frozen_impact_oracle']),
    );

    // attachFinding + transitionFinding + recordRound enforce state machines
    const finding = await container.services.incidents.attachFinding(orgA.ctx, opened.id, {
      findingKey: 'F-LODASH-1',
      title: 'Prototype pollution in PATCH /me/preferences',
      vulnClass: 'prototype_pollution',
      severity: 'CRITICAL',
    });
    const engagingFinding = await container.services.incidents.transitionFinding(
      orgA.ctx,
      opened.id,
      finding.id,
      'engaging',
    );
    expect(engagingFinding.status).toBe('engaging');

    await expect(
      container.services.incidents.transitionFinding(orgA.ctx, opened.id, finding.id, 'merged'),
    ).rejects.toThrow(InvalidTransition);

    const round1Start = await container.services.incidents.recordRound(
      orgA.ctx,
      opened.id,
      finding.id,
      { roundNumber: 1, status: 'blue_patching', variantsTried: 0, winningVariantIds: [], oracleRetries: 0 },
    );
    expect(round1Start.status).toBe('blue_patching');

    // Cannot jump blue_patching -> red_reattack without oracle_check
    await expect(
      container.services.incidents.recordRound(orgA.ctx, opened.id, finding.id, {
        roundNumber: 1,
        status: 'red_reattack',
        variantsTried: 0,
        winningVariantIds: [],
        oracleRetries: 0,
      }),
    ).rejects.toThrow(InvalidTransition);

    await container.services.incidents.recordRound(orgA.ctx, opened.id, finding.id, {
      roundNumber: 1,
      status: 'oracle_check',
      variantsTried: 0,
      winningVariantIds: [],
      oracleRetries: 0,
    });
    await container.services.incidents.recordRound(orgA.ctx, opened.id, finding.id, {
      roundNumber: 1,
      status: 'red_reattack',
      phase1Passed: true,
      variantsTried: 4,
      winningVariantIds: [],
      oracleRetries: 0,
    });
    const round1Held = await container.services.incidents.recordRound(
      orgA.ctx,
      opened.id,
      finding.id,
      {
        roundNumber: 1,
        status: 'held',
        phase1Passed: true,
        variantsTried: 4,
        winningVariantIds: [],
        oracleRetries: 0,
      },
    );
    expect(round1Held.completedAt).toBeTruthy();

    // Frozen oracle cannot be replaced, and its hash must match its script
    await expect(
      container.services.incidents.patchDetail(orgA.ctx, opened.id, {
        oracle: {
          findingId: 'F-LODASH-1',
          script: '{"probes":[]}',
          scriptSha256: createHash('sha256').update('{"probes":[]}', 'utf-8').digest('hex'),
          cleanResult: false,
          exploitedResult: true,
          frozenAt: '2026-11-22T13:00:00.000Z',
        },
      }),
    ).rejects.toThrow(ConflictError);
    await expect(
      container.services.incidents.patchDetail(orgA.ctx, opened.id, {
        oracle: {
          findingId: 'F-OTHER',
          script,
          scriptSha256: 'f'.repeat(64),
          cleanResult: false,
          exploitedResult: true,
          frozenAt: '2026-11-22T13:00:00.000Z',
        },
      }),
    ).rejects.toThrow(ValidationError);
    const afterOracleAttempts = await container.services.incidents.get(orgA.ctx, opened.id);
    expect(afterOracleAttempts.incident.detail.oracles).toHaveLength(1);
    expect(afterOracleAttempts.incident.detail.oracles?.[0]?.scriptSha256).toBe(scriptSha256);

    // New rounds must start at blue_patching and follow a bypassed predecessor
    await expect(
      container.services.incidents.recordRound(orgA.ctx, opened.id, finding.id, {
        roundNumber: 2,
        status: 'held',
        variantsTried: 0,
        winningVariantIds: [],
        oracleRetries: 0,
      }),
    ).rejects.toThrow(InvalidTransition);
    await expect(
      container.services.incidents.recordRound(orgA.ctx, opened.id, finding.id, {
        roundNumber: 2,
        status: 'blue_patching',
        variantsTried: 0,
        winningVariantIds: [],
        oracleRetries: 0,
      }),
    ).rejects.toThrow(ConflictError);

    // evidence cannot overwrite the audited from/to/reason
    await container.services.incidents.transition(orgA.ctx, opened.id, 'escalated', {
      reason: 'Round budget exhausted',
      evidence: { to: 'resolved', from: 'forged', token: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789' },
    });
    const transitionAudit = (await container.repositories.audits.listByOrg(orgA.org.id)).find(
      (a) => a.action === 'incident.transitioned' && a.evidence.to === 'escalated',
    );
    expect(transitionAudit).toBeDefined();
    expect(transitionAudit?.evidence.from).toBe('contained_remediating');
    expect(JSON.stringify(transitionAudit?.evidence)).not.toContain('ghp_abcdefghij');

    // Terminal incident closes its assignment
    await container.services.incidents.transition(orgA.ctx, opened.id, 'resolved', {
      reason: 'Human merged PR',
    });
    const closedAssignment = await container.repositories.assignments.getById(
      orgA.org.id,
      opened.assignmentId,
    );
    expect(closedAssignment?.status).toBe('done');

    // An org without an active worker cannot open incidents
    const lonely = await container.services.auth.signUp(
      {
        orgName: 'No Workers',
        email: 'none@example.com',
        displayName: 'Nobody',
        password: 'StrongPassword!123',
      },
      { userAgent: 'vitest', ipAddress: '127.0.0.1', correlationId: 'corr-lonely' },
    );
    // (sign-up now provisions the response team, so suspend every worker of this org first)
    const lonelyCtx = {
      orgId: lonely.session.organization.id,
      actorId: lonely.session.principal.id,
      correlationId: 'corr-lonely-suspend',
    };
    for (const worker of await container.services.workers.listWorkers(lonelyCtx)) {
      await container.services.workers.transitionLifecycle(lonelyCtx, worker.id, {
        expectedVersion: worker.version,
        nextState: 'suspended',
      });
    }
    await expect(
      container.services.incidents.open(
        {
          orgId: lonely.session.organization.id,
          actorId: lonely.session.principal.id,
          correlationId: 'corr-lonely-open',
        },
        { source: 'cve', targetId: 'x', accountableHumanId: lonely.session.principal.id },
      ),
    ).rejects.toThrow(ValidationError);

    // Filter & cross-org isolation
    expect(await container.services.incidents.list(orgA.ctx, { targetId: 'minibank-mobile' })).toHaveLength(1);
    expect(await container.services.incidents.list(orgB.ctx)).toHaveLength(0);
    await expect(container.services.incidents.get(orgB.ctx, opened.id)).rejects.toThrow(
      NotFoundError,
    );
    await expect(
      container.services.incidents.transition(orgB.ctx, opened.id, 'escalated', {
        reason: 'cross-org hijack attempt',
      }),
    ).rejects.toThrow(NotFoundError);
  });
});
