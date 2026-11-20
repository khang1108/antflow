import { describe, expect, it } from 'vitest';
import {
  approvalDecisionInputSchema,
  createAssignmentInputSchema,
  createWorkerInputSchema,
  runtimeDiagnosticsSchema,
} from './index';

describe('Contract Zod schemas', () => {
  it('validates createWorkerInputSchema and rejects empty fields', () => {
    const valid = createWorkerInputSchema.safeParse({
      orgId: 'org-northstar',
      name: 'Atlas',
      role: 'Software Engineer',
      department: 'Engineering',
      accountableHumanName: 'An Nguyen',
      purpose: 'Deliver isolated engineering PRs.',
    });
    expect(valid.success).toBe(true);

    const invalid = createWorkerInputSchema.safeParse({
      orgId: 'org-northstar',
      name: '   ',
      role: 'Software Engineer',
      department: 'Engineering',
      accountableHumanName: 'An Nguyen',
      purpose: 'Deliver isolated engineering PRs.',
    });
    expect(invalid.success).toBe(false);
  });

  it('validates assignment priority and approval decisions', () => {
    expect(
      createAssignmentInputSchema.safeParse({
        orgId: 'org-northstar',
        workerId: 'dw-eng-002',
        title: 'Implement RBAC',
        businessGoal: 'Enforce tenant isolation',
        project: 'Platform Core',
        priority: 'high',
      }).success,
    ).toBe(true);

    expect(
      approvalDecisionInputSchema.safeParse({
        approvalId: 'ap-401',
        decision: 'consumed',
      }).success,
    ).toBe(false);
  });

  it('validates runtimeDiagnosticsSchema', () => {
    const parsed = runtimeDiagnosticsSchema.parse({
      mode: 'electron',
      platform: 'linux',
      appVersion: '0.2.0',
      persistenceMode: 'demo_local_storage',
      codexStatus: 'not_connected',
      githubStatus: 'not_connected',
    });
    expect(parsed.codexStatus).toBe('not_connected');
  });
});
