
export type PlaybookVersionStatusDto = 'proposed' | 'active' | 'superseded' | 'rejected';

export interface PlaybookVersionDto {
  id: string;
  playbookId: string;
  version: number;
  markdown: string;
  rationale: string;
  proposedBy: string;
  status: PlaybookVersionStatusDto;
  /** No regression runner ships (the in-repo benchmark was removed); activation needs a second approver. */
  regression: 'not_available';
  createdAt: string;
  activatedAt: string | null;
}

export interface PlaybookCatalogEntryDto {
  id: string;
  shippedVersion: number;
  activeVersion: number;
  frontmatter: { id: string; version: number; basis: string[]; campaign_kinds: string[]; techniques: string[]; oracle_hint: string };
  body: string;
  /** The shipped file verbatim (frontmatter + body). */
  markdown: string;
  versions: PlaybookVersionDto[];
}

export type ActivationSubjectKindDto = 'playbook_version' | 'skill_version' | 'suppression_rule';

export type ActivationStatusDto = 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed';

export interface ActivationRequestDto {
  id: string;
  subjectKind: ActivationSubjectKindDto;
  subjectId: string;
  proposedBy: string;
  proposedByKind: 'human' | 'agent';
  status: ActivationStatusDto;
  decidedBy: string | null;
  decisionNote: string | null;
  expiresAt: string;
  decidedAt: string | null;
  consumedAt: string | null;
  createdAt: string;
}

export type SuppressionStatusDto = 'proposed' | 'active' | 'rejected' | 'revoked';

export interface SuppressionRuleDto {
  id: string;
  targetId: string;
  vulnClass: string;
  method: string | null;
  pathPattern: string | null;
  reason: string;
  sourceIncidentId: string | null;
  proposedBy: string;
  status: SuppressionStatusDto;
  createdAt: string;
  activatedAt: string | null;
}

export interface FallbackPrincipalDto {
  name: string;
  description: string;
  /** Header name -> env var name in the target's vaulted .env (never a secret value). */
  headersFromEnv: Record<string, string>;
  ownedObjects: string[];
}

export interface RulesOfEngagementDto {
  inScope: string[];
  outOfScope: string[];
  rateLimitPerMinute: number;
  intensity: 'low' | 'standard' | 'high';
  fallbackPrincipals: FallbackPrincipalDto[];
}
