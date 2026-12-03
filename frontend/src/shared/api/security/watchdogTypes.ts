
export interface WatchdogTickDto {
  packagesQueried: number;
  advisoriesFetched: number;
  incidentsOpened: number;
  skippedKnown: number;
  truncated: boolean;
  completedAt?: string;
  queuedCount?: number;
  filteredCount?: number;
}

export type WatchdogPollTrigger = 'scheduled' | 'manual' | 'onboard' | 'resync';

export interface WatchdogPollRunDto {
  id: string;
  trigger: WatchdogPollTrigger;
  targetIds: string[];
  packagesQueried: number;
  advisoriesFetched: number;
  actionableFound: number;
  incidentsOpened: number;
  queuedCount: number;
  filteredDevOrUncalled: number;
  skippedKnown: number;
  truncated: boolean;
  completedAt: string;
}

export interface WatchdogLockfileCoverageDto {
  path: string;
  ecosystem: string;
  readable: boolean;
  prodPackages: number;
  devPackages: number;
  error?: string;
}

export interface WatchdogTargetCoverageDto {
  targetId: string;
  displayName: string;
  language: string;
  lockfiles: WatchdogLockfileCoverageDto[];
  healthy: boolean;
}

export interface WatchdogCoverageTotalsDto {
  targetsCount: number;
  healthyTargetsCount: number;
  prodPackagesCount: number;
  devPackagesCount: number;
  queuedAssessmentsCount: number;
}

export interface WatchdogCoverageDto {
  targets: WatchdogTargetCoverageDto[];
  totals: WatchdogCoverageTotalsDto;
}

export interface WatchdogConfigDto {
  orgId: string;
  enabled: boolean;
  paused: boolean;
  osvEnabled: boolean;
  threatIntelEnabled: boolean;
  gitSyncEnabled: boolean;
  intervalMinutes: number;
  minSeverity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  maxCampaignsPerTick: number;
  lastTickAt: string | null;
  nextTickAt: string | null;
  updatedAt: string;
  updatedBy: string;
  inFlight?: boolean;
}

export interface UpdateWatchdogConfigInputDto {
  enabled?: boolean;
  paused?: boolean;
  osvEnabled?: boolean;
  threatIntelEnabled?: boolean;
  gitSyncEnabled?: boolean;
  intervalMinutes?: number;
  minSeverity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  maxCampaignsPerTick?: number;
}

export interface CuratedThreatPresetDto {
  presetKey: string;
  bulletinKey: string;
  title: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  cweId: string;
  sourceUrl: string;
  summary: string;
}

export interface ThreatHuntRunDto {
  id: string;
  orgId: string;
  bulletinId: string;
  targetId: string;
  headCommit: string;
  trigger: 'auto' | 'manual';
  prefilterMatched: boolean;
  prefilterReason: string;
  outcome: 'not_applicable' | 'immune' | 'incident_opened' | 'campaign_started' | 'already_open' | 'failed';
  incidentId: string | null;
  /** The focused campaign's audit run this hunt started (`campaign_started` only). */
  auditRunId?: string | null;
  /** That run's campaign and the incidents the Arbiter confirmed (input -> campaign -> incident). */
  campaign?: { auditRunId: string; campaignId: string | null; status: string; incidentIds: string[] } | null;
  matchedFiles: string[];
  createdAt: string;
}

export interface ThreatBulletinDto {
  id: string;
  orgId: string;
  bulletinKey: string;
  sourceKind: 'cve_advisory' | 'security_research' | 'curated_feed' | 'manual_bulletin';
  title: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  cweId: string;
  sourceUrl: string | null;
  rawSummary: string;
  patternCard: {
    patternSummary: string;
    mechanism: string;
    graphSignals: string[];
    codeIndicators: string[];
    guardIndicators: string[];
    attackVector: string;
  };
  status: 'new' | 'distilled' | 'hunted' | 'dismissed';
  createdAt: string;
  updatedAt: string;
  huntRuns?: ThreatHuntRunDto[];
}

export interface SubmitThreatBulletinInputDto {
  presetKey?: string;
  bulletinKey?: string;
  title?: string;
  severity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  cweId?: string;
  sourceUrl?: string;
  summary?: string;
  targetIds?: string[];
}
