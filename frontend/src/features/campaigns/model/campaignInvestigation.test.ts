import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { projectCampaign, type CampaignRecord } from './campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];

describe('S3-02 cursor projection', () => {
  it('hides future nested consumers, task updates, attempts, controls, verdicts and evidence', () => {
    const before = projectCampaign(audit, 2);
    expect(before.candidates).toEqual([]);
    expect(before.verifiers).toEqual([]);
    expect(before.observations[0]?.consumers).toEqual([]);
    expect(before.tasks.find((task) => task.id === 'ownership')?.candidateIds).toEqual([]);
    const discovered = projectCampaign(audit, 4);
    expect(discovered.candidates.find((candidate) => candidate.id === 'demo-candidate-object-access')?.verifierRunIds).toEqual([]);
    expect(discovered.candidates.find((candidate) => candidate.id === 'demo-candidate-object-access')?.attemptIds).toEqual(['object-first']);
    expect(JSON.stringify(discovered)).not.toContain('demo-clean-reset-object');
    const pending = projectCampaign(audit, 5);
    expect(pending.verifiers[0]?.verdict).toBeUndefined();
    expect(pending.verifiers[0]?.checks.some((check) => check.kind === 'control')).toBe(false);
    expect(pending.candidates[0]?.updates.some((update) => update.state === 'confirmed')).toBe(false);
    expect(pending.attempts.find((attempt) => attempt.id === 'object-second')?.result).toBeUndefined();
    expect(pending.evidence.some((ref) => ref.id === 'demo-control')).toBe(false);
    expect(JSON.stringify(pending)).not.toContain('demo-finding-object');
  });

  it('derives distinct candidate/recorded confirmation counts and partial coverage', () => {
    const snapshot = projectCampaign(audit, null);
    expect(snapshot.candidates).toHaveLength(2);
    expect(snapshot.confirmedCandidates).toHaveLength(1);
    expect(snapshot.coverageSummary).toMatchObject({ inventoryKnown: true, applicable: 3, completed: 1, unknown: 1 });
    expect(projectCampaign({ ...audit, coverage: undefined }, null).coverageSummary.inventoryKnown).toBe(false);
    expect(projectCampaign(audit, 0).coverageSummary.completed).toBe(0);
  });

  it('does not present malformed, exploration-only or T3 confirmation as verified', () => {
    for (const record of [
      { ...audit, tier: 'T3' as const },
      { ...audit, verifiers: audit.verifiers?.map((run) => ({ ...run, instance: 'exploration' as const })) },
      { ...audit, verifiers: audit.verifiers?.map((run) => ({ ...run, reset: undefined })) },
      { ...audit, verifiers: audit.verifiers?.map((run) => ({ ...run, checks: run.checks.filter((check) => check.kind !== 'control') })) },
    ]) expect(projectCampaign(record, null).confirmedCandidates).toEqual([]);
  });

  it('filters early event references to known future facts without erasing genuinely missing references', () => {
    const record = { ...audit, events: audit.events.map((event) => ({ ...event, observationIds: ['route-observation', 'missing-observation'], candidateIds: ['demo-candidate-object-access'], findingIds: ['demo-finding-object'] })) };
    expect(projectCampaign(record, 0).events[0]).toMatchObject({ observationIds: ['missing-observation'], candidateIds: [], findingIds: [] });
    expect(projectCampaign(record, 6).events[0]?.findingIds).toEqual(['demo-finding-object']);
  });

  it('uses only selected campaign entities even when another campaign reuses their IDs', () => {
    const isolated = { ...audit, id: 'other', candidates: [], tasks: [], observations: [], verifiers: [], attempts: [], evidence: [] };
    expect(projectCampaign(isolated, null).candidates).toEqual([]);
    expect(projectCampaign(audit, 3).observations[0]?.consumers).toHaveLength(1);
    expect(projectCampaign(audit, 4).observations[0]?.consumers).toHaveLength(2);
  });
});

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
