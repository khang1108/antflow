import type { AdvisoryAssessment, AdvisoryResult, ImpactAssessment } from './campaignModels';
import type { CampaignRecord } from './campaignWorkspace';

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
