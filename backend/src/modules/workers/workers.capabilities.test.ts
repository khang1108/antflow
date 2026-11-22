import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../core/errors';
import type { CapabilityGrantRecord } from '../../repositories/capabilityGrantRepository';
import { CORE_WORKER_PROFILES } from '../security-engine/workforce/workerProfiles';
import {
  APPROVAL_CEILING_ACTIONS,
  HARD_DENY_ACTIONS,
  createDefaultConnectorCatalog,
  evaluatePlatformGuardrail,
  evaluateWorkerGrantDecision,
  validateAndNormalizeIamGrant,
} from './workers.capabilities';

const NOW = '2026-11-22T12:00:00.000Z';

function makeGrant(overrides: Partial<CapabilityGrantRecord>): CapabilityGrantRecord {
  return {
    id: 'grn_1',
    orgId: 'org_1',
    workerId: 'wrk_1',
    effect: 'allow',
    resourceScope: 'scm:github:momo/minibank-mobile',
    actionScope: 'scm:pr:merge',
    conditions: {},
    issuerPrincipalId: 'usr_1',
    policyVersion: 'iam-policy.v1',
    expiresAt: null,
    revokedAt: null,
    createdAt: NOW,
    ...overrides,
  };
}

function collectNonTestTsFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectNonTestTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('I-2 — Workers Capabilities & Human-Only Merge Guardrail', () => {
  it('marks scm:pr:merge as hard_deny and removes it from approval_ceiling', () => {
    expect(HARD_DENY_ACTIONS.has('scm:pr:merge')).toBe(true);
    expect(APPROVAL_CEILING_ACTIONS.has('scm:pr:merge')).toBe(false);

    const guardrail = evaluatePlatformGuardrail('scm:pr:merge', 'scm:github:momo/minibank-mobile');
    expect(guardrail.disposition).toBe('hard_deny');

    expect(() =>
      validateAndNormalizeIamGrant({
        effect: 'allow',
        actionScope: 'scm:pr:merge',
        resourceScope: 'scm:github:momo/minibank-mobile',
        policyVersion: 'iam-policy.v1',
        nowIso: NOW,
      }),
    ).toThrow(ForbiddenError);

    expect(() =>
      validateAndNormalizeIamGrant({
        effect: 'require_approval',
        actionScope: 'scm:pr:merge',
        resourceScope: 'scm:github:momo/minibank-mobile',
        policyVersion: 'iam-policy.v1',
        nowIso: NOW,
      }),
    ).toThrow(ForbiddenError);
  });

  it('denies scm:pr:merge at runtime even if an explicit allow grant exists in storage', () => {
    const decisionExact = evaluateWorkerGrantDecision(
      [makeGrant({ effect: 'allow', actionScope: 'scm:pr:merge' })],
      'scm:pr:merge',
      'scm:github:momo/minibank-mobile',
      NOW,
    );
    expect(decisionExact).toBe('deny');

    const decisionWildcard = evaluateWorkerGrantDecision(
      [makeGrant({ effect: 'allow', actionScope: 'scm:pr:*' })],
      'scm:pr:merge',
      'scm:github:momo/minibank-mobile',
      NOW,
    );
    expect(decisionWildcard).toBe('deny');
  });

  it.each(['deploy:rollout:start', 'deploy:rollout:rollback', 'scm:pr:merge'])(
    'keeps %s hard_deny (human-only) even when an allow grant exists',
    (actionScope) => {
      expect(HARD_DENY_ACTIONS.has(actionScope)).toBe(true);
      expect(evaluatePlatformGuardrail(actionScope, 'scm:github:momo/minibank-mobile').disposition).toBe(
        'hard_deny',
      );
      expect(() =>
        validateAndNormalizeIamGrant({
          effect: 'allow',
          actionScope,
          resourceScope: 'scm:github:momo/minibank-mobile',
          policyVersion: 'iam-policy.v1',
          nowIso: NOW,
        }),
      ).toThrow(ForbiddenError);
      expect(
        evaluateWorkerGrantDecision(
          [makeGrant({ effect: 'allow', actionScope })],
          actionScope,
          'scm:github:momo/minibank-mobile',
          NOW,
        ),
      ).toBe('deny');
    },
  );

  it('registers v5 intel, monitoring, and containment capabilities with expected ceilings', async () => {
    const catalog = await createDefaultConnectorCatalog().listCapabilities({
      orgId: 'org_1',
      actorId: 'usr_1',
      correlationId: 'corr_1',
    });
    const scopes = new Set(catalog.capabilities.map((c) => c.actionScope));
    expect(scopes.has('intel:advisory:read')).toBe(true);
    expect(scopes.has('monitoring:traffic:read')).toBe(true);
    expect(scopes.has('containment:action:propose')).toBe(true);
    expect(scopes.has('containment:action:apply')).toBe(true);

    expect(evaluatePlatformGuardrail('intel:advisory:read', 'intel:advisory:osv').disposition).toBe(
      'delegable',
    );
    expect(
      evaluatePlatformGuardrail('monitoring:traffic:read', 'monitoring:target:minibank-mobile')
        .disposition,
    ).toBe('delegable');
    expect(
      evaluatePlatformGuardrail('containment:action:propose', 'containment:target:minibank-mobile')
        .disposition,
    ).toBe('delegable');
    expect(
      evaluatePlatformGuardrail('containment:action:apply', 'containment:target:minibank-mobile')
        .disposition,
    ).toBe('approval_ceiling');

    expect(() =>
      validateAndNormalizeIamGrant({
        effect: 'allow',
        actionScope: 'containment:action:apply',
        resourceScope: 'containment:target:minibank-mobile',
        policyVersion: 'iam-policy.v1',
        nowIso: NOW,
      }),
    ).toThrow(ForbiddenError);

    const validatedApply = validateAndNormalizeIamGrant({
      effect: 'require_approval',
      actionScope: 'containment:action:apply',
      resourceScope: 'containment:target:minibank-mobile',
      policyVersion: 'iam-policy.v1',
      nowIso: NOW,
    });
    expect(validatedApply.effect).toBe('require_approval');
  });

  it('ensures zero Core Worker profiles contain any scm:* capability or grant', () => {
    for (const profile of CORE_WORKER_PROFILES) {
      expect(profile.capabilities.some((c) => c.actionScope.startsWith('scm:'))).toBe(false);
      expect(profile.jd.capabilities.some((c) => c.startsWith('scm:'))).toBe(false);

      const simulatedGrants: CapabilityGrantRecord[] = profile.capabilities.map((cap, index) =>
        makeGrant({
          id: `grn_${profile.slug}_${index}`,
          workerId: `wrk_${profile.slug}`,
          effect: cap.effect,
          actionScope: cap.actionScope,
          resourceScope: 'scm:github:momo/minibank-mobile',
        }),
      );

      expect(
        evaluateWorkerGrantDecision(
          simulatedGrants,
          'scm:branch:push',
          'scm:github:momo/minibank-mobile',
          NOW,
        ),
      ).toBe('deny');
      expect(
        evaluateWorkerGrantDecision(
          simulatedGrants,
          'scm:pr:create',
          'scm:github:momo/minibank-mobile',
          NOW,
        ),
      ).toBe('deny');
      expect(
        evaluateWorkerGrantDecision(
          simulatedGrants,
          'scm:pr:merge',
          'scm:github:momo/minibank-mobile',
          NOW,
        ),
      ).toBe('deny');
    }
  });

  it('static scan confirms no source file under backend/src calls GitHub pulls /merge', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const sourceFiles = collectNonTestTsFiles(srcRoot);
    expect(sourceFiles.length).toBeGreaterThan(0);

    const forbiddenMergePatterns = [
      /\/pulls[^\n`'"]*\/merge/i,
      /\/repos\/[^\n`'"]*\/pulls[^\n`'"]*\/merge/i,
      /['"`]\/merge['"`]/,
    ];

    for (const filePath of sourceFiles) {
      const content = readFileSync(filePath, 'utf-8');
      for (const pattern of forbiddenMergePatterns) {
        expect(pattern.test(content), `Found forbidden /merge reference in ${filePath}`).toBe(false);
      }
    }
  });
});
