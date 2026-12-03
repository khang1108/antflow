import { API_ENDPOINTS } from '@/shared/config/endpoints';
import { httpClient } from '@/shared/auth/authClient';
import type { HttpClient } from '../httpClient';
import type { WatchdogTickDto, WatchdogPollRunDto, WatchdogCoverageDto, WatchdogConfigDto, UpdateWatchdogConfigInputDto, CuratedThreatPresetDto, ThreatHuntRunDto, ThreatBulletinDto, SubmitThreatBulletinInputDto } from './watchdogTypes';
import type {
  EnvironmentProposalResponseDto,
  RerunEnvironmentAgentResponseDto,
} from './environmentTypes';
import type { AuditScheduleMode, TargetConfigDto, OnboardTargetInputDto, UpdateTargetConfigInputDto, PrepareTargetSandboxResponseDto, OnboardTargetResponseDto, ResyncTargetResponseDto, TargetDeboardCheckDto, DeleteTargetResponseDto, ListTargetsResponseDto } from './targetTypes';
import type { RuntimeStatusDto, TargetAuditScheduleDto, CreateAuditInputDto, CreateAuditResponseDto, AuditRunDto } from './auditTypes';

// ---------------------------------------------------------------------------
// Typed REST Client
// ---------------------------------------------------------------------------

export function createSecurityApi(client: HttpClient) {
  return {
    listTargets: () =>
      client.get<ListTargetsResponseDto>(API_ENDPOINTS.security.targets),

    onboardTarget: (input: OnboardTargetInputDto) =>
      client.post<OnboardTargetResponseDto>('/security/targets/onboard', input),

    getTargetConfig: (targetId: string) =>
      client.get<TargetConfigDto>(
        `/security/targets/${encodeURIComponent(targetId)}/config`,
      ),

    updateTargetConfig: (targetId: string, input: UpdateTargetConfigInputDto) =>
      client.put<OnboardTargetResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}/config`,
        input,
      ),

    prepareTargetSandbox: (targetId: string) =>
      client.post<PrepareTargetSandboxResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}/prepare-sandbox`,
        {},
      ),

    getEnvironmentProposal: (targetId: string) =>
      client.get<EnvironmentProposalResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}/environment-proposal`,
      ),

    rerunEnvironmentAgent: (targetId: string) =>
      client.post<RerunEnvironmentAgentResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}/environment-agent`,
        {},
      ),

    resyncTarget: (targetId: string, input?: { pullRemote?: boolean }) =>
      client.post<ResyncTargetResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}/resync`,
        input ?? {},
      ),

    checkTargetDeboard: (targetId: string) =>
      client.get<TargetDeboardCheckDto>(
        `/security/targets/${encodeURIComponent(targetId)}/deboard-check`,
      ),

    deleteTarget: (targetId: string) =>
      client.delete<DeleteTargetResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}`,
      ),

    createAudit: (input: CreateAuditInputDto) =>
      client.post<CreateAuditResponseDto>(API_ENDPOINTS.security.audits, input),

    listAudits: (limit = 1) =>
      client.get<{ auditRuns: AuditRunDto[] }>(`${API_ENDPOINTS.security.audits}?limit=${limit}`),

    getAudit: (auditRunId: string) =>
      client.get<AuditRunDto>(API_ENDPOINTS.security.auditDetail(auditRunId)),

    getTargetAuditSchedule: (targetId: string) =>
      client.get<TargetAuditScheduleDto>(
        `/security/targets/${encodeURIComponent(targetId)}/audit-schedule`,
      ),

    updateTargetAuditSchedule: (targetId: string, auditSchedule: AuditScheduleMode) =>
      client.post<{ targetId: string; auditSchedule: AuditScheduleMode }>(
        `/security/targets/${encodeURIComponent(targetId)}/audit-schedule`,
        { auditSchedule },
      ),

    getRuntimeStatus: () =>
      client.get<RuntimeStatusDto>('/security/runtime-status'),

    pollWatchdog: (targetIds?: string[]) =>
      client.post<{ tick: WatchdogTickDto }>(
        '/security/watchdog/poll',
        targetIds && targetIds.length > 0 ? { targetIds } : {},
      ),

    getWatchdogHistory: (limit = 15) =>
      client.get<{ pollRuns: WatchdogPollRunDto[] }>(
        `/security/watchdog/history?limit=${limit}`,
      ),

    getWatchdogCoverage: () =>
      client.get<WatchdogCoverageDto>('/security/watchdog/coverage'),

    getWatchdogConfig: () =>
      client.get<{ config: WatchdogConfigDto }>('/security/watchdog/config'),

    updateWatchdogConfig: (patch: UpdateWatchdogConfigInputDto) =>
      client.put<{ config: WatchdogConfigDto }>('/security/watchdog/config', patch),

    runWatchdogNow: () =>
      client.post<{
        osvTick: WatchdogTickDto | null;
        bulletinsProcessed: number;
        incidentsOpened: number;
        /** Plan 6.10: a contextual bulletin match starts a focused campaign, never an incident directly. */
        campaignsStarted: number;
      }>('/security/watchdog/run-now', {}),

    listWatchdogBulletins: () =>
      client.get<{
        bulletins: ThreatBulletinDto[];
        curatedPresets: CuratedThreatPresetDto[];
      }>('/security/watchdog/bulletins'),

    submitWatchdogBulletin: (input: SubmitThreatBulletinInputDto) =>
      client.post<{
        bulletin: ThreatBulletinDto | null;
        huntRuns: ThreatHuntRunDto[];
      }>('/security/watchdog/bulletins', input),
  };
}

export const securityApi = createSecurityApi(httpClient);
