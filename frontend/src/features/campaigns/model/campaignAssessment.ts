import type { AdvisoryAssessment, AdvisoryOutcome, AdvisoryResult, AdvisoryStageId, ImpactAssessment } from './campaignModels';
import type { CampaignRecord, projectCampaign } from './campaignWorkspace';
import { confirmationDisplayIssue } from './campaignVerification';

function latestVisible<T extends { id: string; recordedAt: number }>(records: readonly T[], sequence: number) {
  const visible = new Map<string, T>();
  for (const record of records) {
    if (record.recordedAt <= sequence && (visible.get(record.id)?.recordedAt ?? -1) <= record.recordedAt) visible.set(record.id, record);
  }
  return [...visible.values()];
}

export function projectAssessments(campaign: CampaignRecord, sequence: number) {
  const evidenceIds = (ids: readonly string[]) => ids.filter((id) => !campaign.evidence?.some((ref) => ref.id === id) || campaign.evidence.some((ref) => ref.id === id && ref.availableAt <= sequence));
  let advisory: AdvisoryAssessment | null = null;
  if (campaign.advisory && campaign.advisory.recordedAt <= sequence) {
    const { result, stages, ...metadata } = campaign.advisory;
    let projectedResult: AdvisoryResult | undefined;
    if (result && result.recordedAt <= sequence) {
      if (result.kind === 'outcome') {
        const { candidateId, verifierRunId, ...base } = result;
        projectedResult = { ...base,
          ...(candidateId && (!campaign.candidates?.some((item) => item.id === candidateId) || campaign.candidates.some((item) => item.id === candidateId && item.discoveredAt <= sequence)) ? { candidateId } : {}),
          ...(verifierRunId && (!campaign.verifiers?.some((item) => item.id === verifierRunId) || campaign.verifiers.some((item) => item.id === verifierRunId && item.startedAt <= sequence)) ? { verifierRunId } : {}),
        };
      } else projectedResult = { ...result };
    }
    advisory = {
      ...metadata,
      stages: latestVisible(stages, sequence).map((stage) => ({ ...stage, evidenceIds: evidenceIds(stage.evidenceIds) })),
      ...(projectedResult ? { result: projectedResult } : {}),
    };
  }
  let impact: ImpactAssessment | null = null;
  if (campaign.impact && campaign.impact.recordedAt <= sequence) {
    const { severity, facts, ...metadata } = campaign.impact;
    impact = {
      ...metadata,
      facts: latestVisible(facts, sequence).map((fact) => ({ ...fact })),
      ...(severity && severity.recordedAt <= sequence ? { severity: { ...severity } } : {}),
    };
  }
  return { advisory, impact };
}

export function displayImpactValue(fact: ImpactAssessment['facts'][number]): string {
  if (fact.value === null || fact.value === '') return 'Unavailable';
  if (fact.dimension === 'money' && !(fact.unit && fact.method && fact.sourceRef && fact.conditions)) return 'Unavailable — incomplete monetary provenance';
  return String(fact.value);
}

export interface AdvisoryDisplay {
  kind: 'unavailable' | 'pending' | 'inconclusive' | 'infrastructure_error' | 'budget_exhausted' | 'unsupported' | 'vex' | 'exploitable';
  label: string;
  reason: string;
  outcome?: AdvisoryOutcome;
  vexRef?: string;
  candidateId?: string;
}

// Checks the completeness of a recorded classification for display. Never creates a verdict/VEX.
export function describeAdvisory(snapshot: ReturnType<typeof projectCampaign>, tier: CampaignRecord['tier']): AdvisoryDisplay {
  const assessment = snapshot.advisory;
  if (!assessment) return { kind: 'unavailable', label: 'Assessment unavailable', reason: 'No advisory assessment supplied in this snapshot.' };
  const result = assessment.result;
  if (!result) return { kind: 'pending', label: 'Assessment pending', reason: 'No result recorded at this cursor; no negative conclusion.' };
  if (result.kind !== 'outcome') return {
    kind: result.kind,
    label: result.kind === 'budget_exhausted' ? 'Budget exhausted · inconclusive' : result.kind === 'infrastructure_error' ? 'Infrastructure error · unverified' : 'Inconclusive',
    reason: result.reason,
  };
  const unsupported = (reason: string): AdvisoryDisplay => ({ kind: 'unsupported', label: 'Unverified classification', reason });
  const required: Record<AdvisoryOutcome, readonly [AdvisoryStageId, 'yes' | 'no'][]> = {
    not_present: [['installed', 'no']],
    present_not_reachable: [['installed', 'yes'], ['reachable', 'no']],
    reachable_not_triggerable: [['installed', 'yes'], ['reachable', 'yes'], ['triggerable', 'no']],
    exploitable: [['installed', 'yes'], ['reachable', 'yes'], ['triggerable', 'yes'], ['independently_exploitable', 'yes']],
  };
  for (const [id, expected] of required[result.outcome]) {
    const stage = assessment.stages.find((item) => item.id === id);
    if (!stage || stage.state !== expected) return unsupported(`${id} stage does not support the recorded classification.`);
    if (!stage.evidenceIds.some((ref) => snapshot.evidence.some((item) => item.id === ref))) return unsupported(`${id} evidence unavailable; no VEX or exploit conclusion is inferred.`);
  }
  if (result.outcome === 'exploitable') {
    const run = snapshot.verifiers.find((item) => item.id === result.verifierRunId && item.candidateId === result.candidateId);
    if (!run || run.verdict?.outcome !== 'confirmed' || !snapshot.candidates.some((item) => item.id === result.candidateId)) return unsupported('Recorded independent confirmation and candidate mapping unavailable.');
    const issue = confirmationDisplayIssue(run, tier);
    if (issue) return unsupported(issue);
    return { kind: 'exploitable', label: 'Exploitable · recorded independent confirmation', reason: result.reason, outcome: result.outcome, candidateId: result.candidateId };
  }
  return { kind: 'vex', label: `VEX · ${result.outcome} · no Incident`, reason: result.reason, outcome: result.outcome, vexRef: result.vexRef };
}
