// Presentation-only skill governance records. Sample reports are never benchmark results.
export const PLAYBOOK_SECTIONS = ['basis', 'applies_when', 'setup', 'matrix', 'techniques', 'oracle_control', 'impact'] as const;
export type PlaybookSections = Record<typeof PLAYBOOK_SECTIONS[number], string>;
export interface SkillProposalTrigger { id: string; targetId: string; kind: 'confirmed_finding' | 'heldout_bypass' | 'missed_bug'; label: string }
export interface SkillRegressionReport {
  versionId: string; sourceRef: string; simulated: boolean;
  recall: 'not_degraded' | 'degraded' | 'incomparable'; precision: 'not_degraded' | 'degraded' | 'incomparable'; limitation: string;
}
export interface PlaybookVersion {
  id: string; skillId: string; label: string; version: number; revision: number; authorId: string;
  sections: PlaybookSections; status: 'draft' | 'proposed' | 'active' | 'superseded'; auditRef: string;
  proposal?: { trigger: SkillProposalTrigger; authorId: string };
  regression?: SkillRegressionReport;
  regressionState?: 'unavailable' | 'recorded';
  activationRequest?: { id: string; requestedBy: string; versionId: string; versionRevision: number; status: 'pending' | 'approved' | 'rejected'; reviewerId?: string; reasonSummary?: string };
  activationHistory?: readonly { id: string; requestedBy: string; versionId: string; versionRevision: number; status: 'approved' | 'rejected'; reviewerId: string; reasonSummary: string; auditRef: string }[];
  activation?: { reviewerId: string; reviewedVersionId: string; auditRef: string };
}
export function playbookDraftIssue(sections: PlaybookSections): string | null {
  return PLAYBOOK_SECTIONS.some((section) => !sections[section].trim() || sections[section].length > 2000) ? 'All seven sections require 1–2000 characters; no secrets or raw held-out payloads.' : null;
}
export function skillRegressionIssue(version: PlaybookVersion): string | null {
  const report = version.regression;
  if (!report || report.versionId !== version.id) return 'Comparable regression report for this exact content version is required.';
  return report.recall !== 'not_degraded' || report.precision !== 'not_degraded' ? 'Recall and precision must both be comparable and non-degraded.' : null;
}
