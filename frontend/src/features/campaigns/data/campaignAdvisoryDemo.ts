import type { AdvisoryAssessment, AdvisoryOutcome, EvidenceRef, ImpactAssessment } from '../model/campaignModels';
import type { CampaignRecord } from '../model/campaignWorkspace';

export const ADVISORY_SCENARIOS = [
  'not_present', 'present_not_reachable', 'reachable_not_triggerable', 'exploitable',
  'inconclusive', 'infrastructure_error', 'budget_exhausted', 'missing-dependency-evidence', 'control-disproved', 'cancelled',
] as const;
export type AdvisoryScenario = typeof ADVISORY_SCENARIOS[number];

export const DEMO_ADVISORY_REVIEW: { advisory: AdvisoryAssessment; evidence: readonly EvidenceRef[]; impact: ImpactAssessment } = {
  advisory: {
    recordedAt: 0, advisoryRef: 'DEMO-ADV-001', targetRef: 'demo-notification-target',
    stages: [
      { id: 'installed', recordedAt: 1, state: 'yes', reason: 'Synthetic dependency record supplied.', evidenceIds: ['demo-dependency-record'] },
      { id: 'reachable', recordedAt: 2, state: 'no', reason: 'Synthetic importer inventory does not reach the affected operation.', evidenceIds: ['demo-reachability-record'] },
      { id: 'triggerable', recordedAt: 2, state: 'not_run', reason: 'No reachability evidence supporting a trigger test.', evidenceIds: [] },
      { id: 'independently_exploitable', recordedAt: 2, state: 'not_run', reason: 'No exploitable candidate for independent confirmation.', evidenceIds: [] },
    ],
    result: { kind: 'outcome', outcome: 'present_not_reachable', recordedAt: 2, reason: 'Sample evidence-backed negative classification; no Incident.', vexRef: 'demo-vex-evidence-001' },
  },
  evidence: [
    { id: 'demo-dependency-record', label: 'Demo dependency inventory', availableAt: 1, summary: 'Synthetic package/version record; not a live OSV lookup.' },
    { id: 'demo-reachability-record', label: 'Demo importer inventory', availableAt: 2, summary: 'Synthetic import analysis supports this sample classification only.' },
  ],
  impact: {
    recordedAt: 0,
    facts: [
      { id: 'demo-zero-exposure', dimension: 'quantification', recordedAt: 2, label: 'Cross-principal responses in sample controls', value: 0, unit: 'responses', sampleSize: 10, method: 'Synthetic paired-principal control records', measuredAt: '2026-11-29T09:13:02.000Z', sourceRef: 'demo-reachability-record', conditions: 'Demo controls only; not a claim of zero vulnerabilities or production exposure.' },
      { id: 'demo-money-unknown', dimension: 'money', recordedAt: 2, label: 'Monetary exposure', value: null, unit: 'Unavailable', conditions: 'No monetary measurement or extrapolation supplied.' },
    ],
  },
};

// New samples are independent Campaign records, never retroactive edits to an active history.
export function createAdvisorySample(base: CampaignRecord, scenario: AdvisoryScenario, id: string): CampaignRecord {
  const canonical: AdvisoryOutcome | null = scenario === 'missing-dependency-evidence' ? 'present_not_reachable'
    : scenario === 'not_present' || scenario === 'present_not_reachable' || scenario === 'reachable_not_triggerable' || scenario === 'exploitable' ? scenario : null;
  const evidence: EvidenceRef[] = [
    { id: `${id}-installed`, label: 'Demo installed-package evidence', availableAt: 1, summary: 'Synthetic dependency evidence; not an actual CVE claim.' },
    { id: `${id}-reachable`, label: 'Demo reachability evidence', availableAt: 2, summary: 'Synthetic route/importer evidence.' },
    { id: `${id}-trigger`, label: 'Demo trigger evidence', availableAt: 3, summary: 'Synthetic trigger/control evidence.' },
    { id: `${id}-oracle`, label: 'Demo independent oracle evidence', availableAt: 6, summary: 'Synthetic independent verifier metadata only; no held-out payload.' },
  ];
  const advisory: AdvisoryAssessment = {
    recordedAt: 0, advisoryRef: 'DEMO-ADV-SAMPLE', targetRef: `${id}-target`,
    stages: [
      { id: 'installed', recordedAt: 1, state: scenario === 'infrastructure_error' ? 'failed' : canonical === 'not_present' ? 'no' : 'yes', reason: scenario === 'infrastructure_error' ? 'Sandbox unavailable; dependency evidence not established.' : 'Recorded synthetic package check.', evidenceIds: scenario === 'missing-dependency-evidence' || scenario === 'infrastructure_error' ? [] : [`${id}-installed`] },
      { id: 'reachable', recordedAt: 2, state: canonical === 'not_present' || scenario === 'infrastructure_error' ? 'not_run' : canonical === 'present_not_reachable' ? 'no' : 'yes', reason: 'Recorded synthetic reachability stage; unrun is not a pass.', evidenceIds: [`${id}-reachable`] },
      { id: 'triggerable', recordedAt: 3, state: canonical === 'not_present' || canonical === 'present_not_reachable' || scenario === 'infrastructure_error' ? 'not_run' : canonical === 'reachable_not_triggerable' ? 'no' : scenario === 'budget_exhausted' || scenario === 'cancelled' ? 'unavailable' : 'yes', reason: 'Recorded sample trigger stage; no missing step is inferred.', evidenceIds: [`${id}-trigger`] },
      { id: 'independently_exploitable', recordedAt: 6, state: canonical === 'exploitable' ? 'yes' : scenario === 'control-disproved' ? 'no' : 'not_run', reason: scenario === 'control-disproved' ? 'Independent sample control disproved the candidate; no exploitable classification.' : 'Independent confirmation is separate from exploration.', evidenceIds: canonical === 'exploitable' || scenario === 'control-disproved' ? [`${id}-oracle`] : [] },
    ],
    result: canonical ? {
      kind: 'outcome', outcome: canonical, recordedAt: 6, reason: 'Recorded synthetic classification; not a real vulnerability verdict.',
      ...(canonical !== 'exploitable' ? { vexRef: `${id}-vex-summary` } : { candidateId: base.candidates?.[0]?.id, verifierRunId: base.verifiers?.[0]?.id }),
    } : {
      kind: scenario === 'infrastructure_error' ? 'infrastructure_error' : scenario === 'budget_exhausted' ? 'budget_exhausted' : 'inconclusive',
      recordedAt: 6,
      reason: scenario === 'cancelled' ? 'Sample run cancelled before a supported conclusion.' : scenario === 'control-disproved' ? 'Independent sample control disproved the candidate; no negative VEX is inferred.' : 'Sample run has no supported security conclusion.',
    },
  };
  const exploitable = canonical === 'exploitable';
  const disproved = scenario === 'control-disproved';
  return {
    ...base, id, title: `Advisory sample: ${scenario}`, source: 'Advisory',
    status: scenario === 'infrastructure_error' ? 'Failed' : scenario === 'cancelled' ? 'Cancelled' : 'Completed',
    outcome: `Demo · ${scenario} · not a real assessment`,
    sessions: exploitable || disproved ? base.sessions.map((session) => ({ ...session, finishedAt: session.finishedAt ?? 6 })) : [{
      id: `${id}-lead`, role: 'advisory-analyst', owner: 'Threat Intel Analyst', task: 'Review synthetic advisory evidence', startedAt: 0, finishedAt: 6,
    }],
    events: ['Advisory sample planned', 'Package evidence recorded', 'Reachability evidence recorded', 'Trigger stage recorded', 'Evidence inspection', 'Confirmation review', 'Sample assessment recorded'].map((title, index) => ({
      id: `${id}-event-${index}`, time: `09:44:0${index}`, actor: 'Demo advisory source', title,
      detail: index === 6 ? `Synthetic ${scenario} record; no real security claim or Incident.` : 'Recorded sample evidence stage; no request or verifier execution triggered.',
    })),
    tier: exploitable || disproved ? 'T1' : 'T2',
    candidates: exploitable ? base.candidates : disproved ? base.candidates?.slice(1, 2) : [],
    verifiers: exploitable ? base.verifiers : disproved ? base.verifiers?.slice(1, 2) : [],
    attempts: exploitable || disproved ? base.attempts : [],
    tasks: [], observations: [], coverage: undefined,
    execution: exploitable || disproved ? base.execution : undefined,
    findingIds: undefined, incidentIds: undefined,
    advisory, evidence: [...(exploitable || disproved ? base.evidence ?? [] : []), ...evidence],
    impact: { recordedAt: 0, facts: [
      { id: `${id}-quantification`, dimension: 'quantification', recordedAt: 6, label: 'Synthetic observed control exposure', value: canonical === 'not_present' ? 0 : null, unit: 'responses', sampleSize: canonical === 'not_present' ? 10 : undefined, method: canonical === 'not_present' ? 'Synthetic control sample' : undefined, sourceRef: canonical === 'not_present' ? `${id}-installed` : undefined, conditions: 'Demo only; missing values are unknown, not zero.' },
      { id: `${id}-money`, dimension: 'money', recordedAt: 6, label: 'Monetary exposure', value: null, conditions: 'No supplied monetary measurement.' },
    ] },
  };
}
