export type SidecarKindDto = 'postgres' | 'redis' | 'mysql';

export interface SidecarServiceSpecDto {
  kind: SidecarKindDto;
  initSql?: string;
}

export interface EnvironmentEnvVarDto {
  name: string;
  value?: string;
  from?: 'sidecar';
}

export interface EnvironmentPlanDto {
  baseImage: string;
  install: string[];
  run: {
    command: string;
    port: number;
    healthcheck: string;
  };
  env: EnvironmentEnvVarDto[];
  services: SidecarServiceSpecDto[];
  allowScripts: string[];
}

export type EnvironmentSetupStatusDto = 'running' | 'ready' | 'failed' | 'applied';

export type EnvironmentTryStageDto = 'validate' | 'build' | 'boot' | 'health';

export interface EnvironmentProposalStateDto {
  status: EnvironmentSetupStatusDto;
  startedAt: string;
  finishedAt: string | null;
  triesUsed: number;
  plan: EnvironmentPlanDto | null;
  proposedPipelineYaml: string | null;
  missingEnvKeys: string[];
  lastStage: EnvironmentTryStageDto | null;
  lastLog: string | null;
  appliedAt: string | null;
  /** false: needs approved install scripts before it can pass its healthcheck. */
  verified?: boolean;
}

export interface EnvironmentProposalResponseDto {
  targetId: string;
  proposal: EnvironmentProposalStateDto | null;
  savedPipelineYaml: string;
  savedEnvKeys: string[];
}

export interface RerunEnvironmentAgentResponseDto {
  targetId: string;
  queued: boolean;
  proposal: EnvironmentProposalStateDto;
}
