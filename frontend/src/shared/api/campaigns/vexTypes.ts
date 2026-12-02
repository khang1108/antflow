
/** Design §6: where the advisory chain stopped for one target and advisory. */
export type VexStatusDto =
  | 'not_present'
  | 'present_not_reachable'
  | 'reachable_not_triggerable'
  | 'exploitable'
  | 'under_investigation';

export interface VexEvidenceStepDto {
  step: 1 | 2 | 3 | 4;
  question: 'installed' | 'called' | 'triggerable' | 'exploitable';
  detail: string;
  fixCommits?: Array<{ url: string; filesChanged: string[]; truncated: boolean }>;
  assessment?: { triggerable: boolean; condition: string; carrier: string; observableImpact: string; evidence: string[] } | null;
  reachablePaths?: Array<{ entrypoint: string; callSite: string }>;
}

export interface VexStatementDto {
  id: string;
  targetId: string;
  advisoryId: string;
  aliases: string[];
  package: string;
  status: VexStatusDto;
  evidence: VexEvidenceStepDto[];
  campaignId: string | null;
  incidentId: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}
