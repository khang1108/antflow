import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  approvalGateArtifactSchema,
  codeGraphArtifactSchema,
  runtimeEventEnvelopeSchema,
  targetManifestSchema,
  threatModelArtifactSchema,
} from './types';

const VALID_SHA256 = 'a'.repeat(64);

describe('security-engine Zod contracts', () => {
  it('parses TargetManifest with safe defaults and rejects bad IDs/repos', () => {
    const valid = targetManifestSchema.parse({
      targetId: 'finledger-pay',
      displayName: 'FinLedger Pay',
      repoRef: 'backend/fixtures/targets/finledger-pay',
      githubRepo: 'team/antflow-security-sandbox',
      runtime: {
        language: 'node_ts',
        startCommand: 'npx tsx src/server.ts',
        healthUrl: 'http://127.0.0.1:18080/health',
        testCommand: 'npm test',
      },
    });
    expect(valid.githubRepo).toBe('team/antflow-security-sandbox');
    expect(valid.baseBranch).toBe('main');
    expect(valid.runtime.envFile).toBe('.env.sandbox');
    expect(valid.defaultSkillPacks).toEqual(['owasp-deep']);
    expect(valid.dependencyManifests).toEqual([]);
    expect(valid.notificationRoutes).toEqual([]);
    expect(valid.statePaths).toEqual([]);
    expect(valid.invariantProbes).toEqual([]);

    const fixtureManifestPath = path.resolve(
      process.cwd(),
      'fixtures/targets/finledger-pay/antflow.target.json',
    );
    const fixtureManifestRaw = JSON.parse(readFileSync(fixtureManifestPath, 'utf-8')) as unknown;
    const fixtureParsed = targetManifestSchema.parse(fixtureManifestRaw);
    expect(fixtureParsed.targetId).toBe('finledger-pay');
    expect(fixtureParsed.dependencyManifests).toEqual([]);
    expect(fixtureParsed.notificationRoutes).toEqual([]);

    expect(() =>
      targetManifestSchema.parse({
        targetId: 'Bad_Id!',
        displayName: 'Invalid',
        repoRef: 'foo',
        runtime: {
          language: 'node_ts',
          startCommand: 'node app.js',
          testCommand: 'npm test',
        },
      }),
    ).toThrow();
  });

  it('parses CodeGraphArtifact and defaults optional enrichment arrays', () => {
    const parsed = codeGraphArtifactSchema.parse({
      targetId: 'finledger-pay',
      auditScope: 'full_service',
      stats: { files: 10, symbols: 42, entrypoints: 5, sinks: 6, attackPaths: 4 },
      godNodes: [{ id: 'transfer', label: 'transfer()', edges: 8 }],
      attackPaths: [
        {
          entrypoint: 'POST /settlements/:txId/refund',
          sink: 'SINK_LEDGER_WRITE',
          guards: ['requireAuth'],
          filesInPath: ['src/app.ts', 'src/routes/settlement.ts'],
        },
      ],
    });
    expect(parsed.attackPaths[0]?.sharedStateWith).toEqual([]);
    expect(parsed.sharedStateContention).toEqual([]);
    expect(parsed.diffBlastRadiusFiles).toEqual([]);
  });

  it('caps ThreatModelArtifact hypotheses at 8', () => {
    const makeHypothesis = (i: number) => ({
      id: `H${i}`,
      title: `Hypothesis ${i}`,
      cweId: 'CWE-362',
      severity: 'HIGH' as const,
      affectedFiles: ['src/server.ts'],
      attackVector: 'concurrent double spend',
      whyStaticScannerMisses: 'spans 2 endpoints',
    });

    const ok = threatModelArtifactSchema.parse({
      artifactVersion: '1.0',
      targetId: 'finledger-pay',
      detectedStack: {
        language: 'node_ts',
        framework: 'express',
        runtimeSupport: 'supported',
        hasPackageTests: true,
      },
      entrypoints: [{ kind: 'http_route', methodOrAction: 'POST /withdraw', location: 'src/a.ts:10' }],
      trustBoundaries: ['http -> ledger'],
      hypotheses: Array.from({ length: 8 }, (_, idx) => makeHypothesis(idx + 1)),
    });
    expect(ok.hypotheses).toHaveLength(8);

    expect(() =>
      threatModelArtifactSchema.parse({
        ...ok,
        hypotheses: Array.from({ length: 9 }, (_, idx) => makeHypothesis(idx + 1)),
      }),
    ).toThrow();
  });

  it('validates ApprovalGateArtifact', () => {
    const gate = approvalGateArtifactSchema.parse({
      approvalRequestId: 'appr_1',
      sessionId: 'sess_1',
      findingId: 'V1-FL',
      actionFingerprint: VALID_SHA256,
      prMode: 'github_sandbox_draft_pr',
      dualOracle: {
        phase: 'phase1_deterministic',
        securityPocRedToGreen: true,
        regressionTestsPassed: true,
        existingTestsUnmodified: true,
        retriesUsed: 1,
        evidenceSummary: 'PoC blocked 409, 14/14 tests passed',
      },
      complianceSummaryTT77: {
        assessmentPeriodMonths: 3,
        highCriticalConfirmedCount: 1,
        falsePositivesFilteredCount: 2,
        recommendation: 'RELEASE_SAFE_WITH_FIX',
      },
    });
    expect(gate.advisoryReviews).toEqual([]);
    expect(gate.publishMode).toBe('human_approval');
  });

  it('validates SSE RuntimeEventEnvelope including v5 events and rejects unknown events', () => {
    const evt = runtimeEventEnvelopeSchema.parse({
      id: 'evt_1',
      sessionId: 'sess_1',
      correlationId: 'corr_1',
      sequenceNumber: 0,
      eventType: 'CODE_GRAPH_BUILT',
      workerId: null,
      origin: 'code-graph',
      payload: { attackPaths: 4 },
      occurredAt: '2026-11-21T20:00:00.000Z',
    });
    expect(evt.eventType).toBe('CODE_GRAPH_BUILT');

    const v5Evt = runtimeEventEnvelopeSchema.parse({
      ...evt,
      eventType: 'DRAFT_PR_AUTO_OPENED',
    });
    expect(v5Evt.eventType).toBe('DRAFT_PR_AUTO_OPENED');

    expect(() =>
      runtimeEventEnvelopeSchema.parse({ ...evt, eventType: 'UNKNOWN_EVENT' }),
    ).toThrow();
  });
});
