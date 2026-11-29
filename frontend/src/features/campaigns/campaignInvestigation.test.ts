import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from './campaignDemo';
import type { CampaignRecord } from './campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];

describe('S3-01 investigation presentation records', () => {
  it('represents two independent candidates, retries and recorded verifier decisions', () => {
    expect(audit.candidates).toHaveLength(2);
    expect(audit.candidates?.[0]?.attemptIds).toHaveLength(2);
    expect(audit.candidates?.[1]?.sessionIds).toEqual(['race']);
    expect(audit.verifiers?.map((run) => run.verdict?.outcome)).toEqual(['confirmed', 'disproved']);
    expect(audit.verifiers?.[1]?.oracle?.confidence).toBe('lower');
    expect(audit.attempts?.[0]?.result?.outcome).toBe('failed');
  });

  it('supports multiple observation consumers and an unconsumed/missing evidence relation', () => {
    const shared = audit.observations?.[0];
    expect(shared?.consumers).toHaveLength(2);
    for (const consumer of shared?.consumers ?? []) {
      expect(audit.tasks?.some((task) => task.id === consumer.taskId)).toBe(true);
      expect(audit.sessions.some((session) => session.id === consumer.sessionId)).toBe(true);
    }
    expect(audit.observations?.[1]?.consumers).toEqual([]);
    expect(audit.evidence?.some((ref) => ref.id === audit.observations?.[1]?.evidenceIds[0])).toBe(false);
  });

  it('keeps partial/unknown/not-applicable coverage distinct across the six playbooks', () => {
    expect(audit.coverage?.map((row) => row.id)).toEqual(['api1-bola', 'api5-bfla', 'api3-bopla', 'api6-flow-race', 'api2-broken-auth', 'advisory-verify']);
    expect(new Set(audit.coverage?.map((row) => row.applicability))).toEqual(new Set(['applicable', 'not_applicable', 'unknown']));
    expect(audit.coverage?.some((row) => row.results.some((result) => result.result === 'incomplete'))).toBe(true);
  });

  it('allows absent optional evidence and empty arrays without inventing an outcome', () => {
    const empty: CampaignRecord = { ...audit, candidates: [], verifiers: [], observations: [], coverage: [], tasks: [], attempts: [], evidence: undefined };
    expect(empty.verifiers).toEqual([]);
    expect(empty.evidence).toBeUndefined();
    expect(DEMO_CAMPAIGNS[1].tier).toBe('T2');
    expect(DEMO_CAMPAIGNS[2].tier).toBe('T3');
    expect(DEMO_CAMPAIGNS[2].verifiers).toBeUndefined();
  });
});
