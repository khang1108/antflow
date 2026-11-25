import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { createDatabaseClient } from '../db/client';
import { createAssignmentRepository } from './assignment.repository';
import { createAuditRepository } from '../core/audit/auditRepository';
import { createCanvasRepository } from './canvas.repository';
import { createOrganizationRepository } from '../auth/organization.repository';
import { ConflictError, NotFoundError, type RequestContext } from '../core/context';
import { createWorkerRepository } from './worker.repository';

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'antflow-backend-test-'));
  tempDirs.push(dir);
  return join(dir, 'test.db');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Slice 1A — SQLite Persistence & Repositories', () => {
  it('persists workers, versioned JDs, assignments, audit events, and canvas across reopen', async () => {
    const dbPath = createTempDbPath();

    const ctxA: RequestContext = {
      orgId: 'org_alpha',
      actorId: 'usr_alice',
      correlationId: 'corr_1',
    };

    // First boot: create org, worker + JD, assignment, audit, canvas
    const client1 = createDatabaseClient(dbPath);
    const orgs1 = createOrganizationRepository(client1);
    const workers1 = createWorkerRepository(client1);
    const assignments1 = createAssignmentRepository(client1);
    const audits1 = createAuditRepository(client1);
    const canvas1 = createCanvasRepository(client1);

    await orgs1.ensureOrganization({ id: ctxA.orgId, name: 'Alpha Corp' });
    await orgs1.ensurePrincipal({
      id: ctxA.actorId,
      orgId: ctxA.orgId,
      email: 'alice@alpha.dev',
      displayName: 'Alice',
      roles: ['owner'],
      authSource: 'local',
    });

    const { worker, jdVersion } = await workers1.createWithInitialJd(ctxA, {
      displayName: 'Atlas',
      roleTitle: 'Digital Software Engineer',
      accountableHumanId: ctxA.actorId,
      initialJd: {
        mission: 'Ship verified TypeScript features safely',
        responsibilities: ['Implement slice', 'Write tests'],
        permittedOutcomes: ['Pull request ready for review'],
        capabilities: ['repo:read', 'worktree:edit'],
        escalationPolicy: 'Escalate to Alice on policy denial',
        kpis: ['test_pass_rate'],
        policyRefs: ['pol_default_v1'],
      },
    });

    expect(worker.activeJdVersionId).toBe(jdVersion.id);
    expect(jdVersion.versionNumber).toBe(1);

    const jdV2 = await workers1.createJdVersion(ctxA, {
      workerId: worker.id,
      mission: 'Ship verified features and maintain docs',
      responsibilities: ['Implement slice', 'Write tests', 'Update docs'],
      permittedOutcomes: ['Pull request ready for review'],
      capabilities: ['repo:read', 'worktree:edit'],
      escalationPolicy: 'Escalate to Alice on policy denial',
      kpis: ['test_pass_rate', 'doc_sync'],
      policyRefs: ['pol_default_v1'],
    });
    expect(jdV2.versionNumber).toBe(2);

    const assignment = await assignments1.create(ctxA, {
      workerId: worker.id,
      title: 'Implement SQLite persistence',
      goal: 'Persist workers and assignments cleanly',
      acceptanceCriteria: ['Migrations pass', 'Tests pass'],
      priority: 'high',
    });

    await audits1.append(ctxA, {
      workerId: worker.id,
      action: 'assignment.created',
      targetType: 'assignment',
      targetId: assignment.id,
      outcome: 'success',
      evidence: { title: assignment.title },
    });

    await canvas1.save(ctxA, {
      nodes: [{ id: 'n1', type: 'agent' }],
      edges: [],
    });

    client1.close();

    // Second boot: verify migrations are idempotent and data survives restart
    const client2 = createDatabaseClient(dbPath);
    const workers2 = createWorkerRepository(client2);
    const assignments2 = createAssignmentRepository(client2);
    const audits2 = createAuditRepository(client2);
    const canvas2 = createCanvasRepository(client2);

    const persistedWorker = await workers2.getById(ctxA.orgId, worker.id);
    expect(persistedWorker?.displayName).toBe('Atlas');
    expect(persistedWorker?.activeJdVersionId).toBe(jdV2.id);

    const jdHistory = await workers2.listJdVersions(ctxA.orgId, worker.id);
    expect(jdHistory).toHaveLength(2);
    expect(jdHistory[0]?.versionNumber).toBe(2);

    const persistedAssignments = await assignments2.listByOrg(ctxA.orgId);
    expect(persistedAssignments).toHaveLength(1);
    expect(persistedAssignments[0]?.id).toBe(assignment.id);

    const persistedAudits = await audits2.listByOrg(ctxA.orgId);
    expect(persistedAudits).toHaveLength(1);
    expect(persistedAudits[0]?.action).toBe('assignment.created');

    const persistedCanvas = await canvas2.getByOrg(ctxA.orgId);
    expect(persistedCanvas?.nodes).toEqual([{ id: 'n1', type: 'agent' }]);

    client2.close();
  });

  it('enforces cross-tenant orgId isolation and optimistic concurrency', async () => {
    const client = createDatabaseClient(':memory:');
    const orgs = createOrganizationRepository(client);
    const workers = createWorkerRepository(client);
    const assignments = createAssignmentRepository(client);

    const ctxA: RequestContext = {
      orgId: 'org_a',
      actorId: 'usr_a',
      correlationId: 'c_a',
    };
    const ctxB: RequestContext = {
      orgId: 'org_b',
      actorId: 'usr_b',
      correlationId: 'c_b',
    };

    await orgs.ensureOrganization({ id: 'org_a', name: 'Org A' });
    await orgs.ensureOrganization({ id: 'org_b', name: 'Org B' });

    const { worker } = await workers.createWithInitialJd(ctxA, {
      displayName: 'Atlas',
      roleTitle: 'Engineer',
      accountableHumanId: 'usr_a',
      initialJd: {
        mission: 'Build safely',
        responsibilities: ['Code'],
        permittedOutcomes: ['PR'],
        capabilities: ['repo:read'],
        escalationPolicy: 'Escalate',
        kpis: ['quality'],
        policyRefs: ['pol_1'],
      },
    });

    const assignment = await assignments.create(ctxA, {
      workerId: worker.id,
      title: 'Task A',
      goal: 'Goal A',
      acceptanceCriteria: ['Done'],
      priority: 'medium',
    });

    // Cross-tenant reads and updates must fail
    expect(await workers.listByOrg('org_b')).toHaveLength(0);
    expect(await workers.getById('org_b', worker.id)).toBeNull();
    await expect(
      workers.updateLifecycleState(ctxB, {
        workerId: worker.id,
        nextState: 'qualifying',
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await expect(
      assignments.updateStatus(ctxB, {
        assignmentId: assignment.id,
        nextStatus: 'running',
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    // Optimistic concurrency mismatch must throw ConflictError
    const updated = await workers.updateLifecycleState(ctxA, {
      workerId: worker.id,
      nextState: 'qualifying',
      expectedVersion: 1,
    });
    expect(updated.version).toBe(2);

    await expect(
      workers.updateLifecycleState(ctxA, {
        workerId: worker.id,
        nextState: 'active',
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    client.close();
  });

  it('serves /health endpoint with sqlite persistence mode', async () => {
    const { app } = buildApp({ dbPath: ':memory:' });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: true,
      service: 'antflow-local-api',
      persistenceMode: 'sqlite',
      version: '0.2.0',
    });
    await app.close();
  });
});
