
import type { EnvironmentProposalStateDto } from './environmentTypes';

// ---------------------------------------------------------------------------
// Domain DTOs (Contract Section 1)
// ---------------------------------------------------------------------------

export type TargetLanguage = 'node_ts' | 'python' | 'other';

export type TargetEcosystem = 'node_ts' | 'python' | 'go' | 'java' | 'rust' | 'php' | 'other';

export type TargetSource = 'fixture' | 'git_clone';

export type AuditScope = 'full_service' | 'diff_scoped';

export type AuditScheduleMode = 'off' | 'nightly_diff' | 'weekly_full';

export interface TargetGraphStatsDto {
  files: number;
  symbols: number;
  entrypoints: number;
  sinks: number;
  attackPaths: number;
  crossServiceLinksCount: number;
}

export interface RegisteredTargetDto {
  targetId: string;
  displayName: string;
  language: TargetLanguage;
  ecosystems?: TargetEcosystem[];
  repoRef: string;
  githubRepo?: string | null;
  baseBranch: string;
  defaultSkillPacks: string[];
  pipelineYaml?: string | null;
  envKeys?: string[];
  hasEnvVars?: boolean;
  gatewayUpstreamUrl?: string | null;
  bugCount?: number;
  decoyCount?: number;
  source?: TargetSource;
  graphStats?: TargetGraphStatsDto;
  environmentProposal?: EnvironmentProposalStateDto | null;
}

export interface TargetConfigDto {
  targetId: string;
  displayName: string;
  repoRef: string;
  baseBranch: string;
  githubRepo: string | null;
  pipelineYaml: string;
  envKeys: string[];
  hasEnvVars: boolean;
  gatewayUpstreamUrl: string | null;
}

export interface TargetOnboardingSummaryDto {
  targetId: string;
  departmentId: string;
  departmentName: string;
  workerCount: number;
  graphStats: {
    files: number;
    symbols: number;
    entrypoints: number;
    sinks: number;
    attackPaths: number;
  };
  crossServiceLinksCount: number;
  connectedServices: string[];
}

export interface OnboardTargetInputDto {
  repoUrl: string;
  targetId?: string;
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string;
  pipelineYaml?: string;
  envText?: string;
}

export interface UpdateTargetConfigInputDto {
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string | null;
  pipelineYaml: string;
  envText?: string;
  clearEnv?: boolean;
  /** Design §14.11: values layered on top of every member's .env when this repo runs inside its system. */
  systemEnvText?: string;
  clearSystemEnv?: boolean;
}

export interface PrepareTargetSandboxResponseDto {
  targetId: string;
  imageTag: string;
  cacheHit: boolean;
  built: boolean;
  durationMs: number;
  skippedReason?: string;
}

export interface OnboardTargetResponseDto {
  target: RegisteredTargetDto;
  onboarding: TargetOnboardingSummaryDto;
}

export interface ResyncTargetResponseDto {
  target: RegisteredTargetDto;
  onboarding?: TargetOnboardingSummaryDto;
}

export interface TargetDeboardCheckDto {
  targetId: string;
  removable: boolean;
  source: TargetSource;
  blockers: {
    activeRollouts: number;
    activeContainments: number;
    runningAudits: number;
    inFlightIncidents: number;
  };
  impact: {
    activePoliciesToRevoke: number;
    historicalIncidentsPreserved: number;
    willDeleteManagedWorkspace: boolean;
  };
}

export interface DeleteTargetResponseDto {
  deletedTargetId: string;
  policiesRevoked: number;
  workspaceRemoved: boolean;
}

export interface SkillPackDto {
  id: string;
  label: string;
  description: string;
}

export interface ListTargetsResponseDto {
  targets: RegisteredTargetDto[];
  fleetCrossServiceLinksCount?: number;
  skillPacks: SkillPackDto[];
}
