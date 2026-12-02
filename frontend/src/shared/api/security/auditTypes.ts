import type { WatchdogTickDto } from './watchdogTypes';
import type { AuditScope, AuditScheduleMode } from './targetTypes';

export interface RuntimeStatusDto {
  watchdog: {
    enabled: boolean;
    intervalMs: number;
    inFlight: boolean;
    lastTick: WatchdogTickDto | null;
  };
  anomaly: {
    enabled: boolean;
    windowSeconds: number;
  };
  auditScheduler: {
    enabled: boolean;
    scheduledHour: number;
  };
  gateway: {
    port: number;
    listening?: boolean;
    servingTargetsCount?: number;
  };
  sandbox: {
    enabled: boolean;
  };
  notifications: {
    inApp: boolean;
    slackConfigured: boolean;
  };
}

export interface TargetAuditScheduleDto {
  targetId: string;
  auditSchedule: AuditScheduleMode;
  scheduledHour: number;
  lastScheduledRun: AuditRunDto | null;
}

export interface CreateAuditInputDto {
  targetId: string;
  auditScope: AuditScope;
  baseRef?: string;
}

export type AuditRunStatus = 'running' | 'completed' | 'inconclusive' | 'failed' | 'unsupported_runtime';

export interface CreateAuditResponseDto {
  auditRunId: string;
  status: AuditRunStatus;
}

/** One Recon hypothesis as stored on the audit run (and on each `source: audit` incident). */
export interface AuditHypothesisDto {
  id: string;
  origin: 'recon' | 'triage';
  title: string;
  cweId: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  attackVector: string;
  affectedFiles: string[];
  entrypoints: { kind: string; methodOrAction: string; location: string }[];
  tt77ControlRef?: string;
}

export interface AuditRunDto {
  id: string;
  targetId: string;
  auditScope: AuditScope;
  baseRef: string | null;
  headCommit: string | null;
  status: AuditRunStatus;
  hypotheses: AuditHypothesisDto[];
  incidentIds: string[];
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number | null;
}
