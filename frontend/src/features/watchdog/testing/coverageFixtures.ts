import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import type {
  RuntimeStatusDto,
  WatchdogConfigDto,
  WatchdogCoverageDto,
  WatchdogPollRunDto
} from '@/shared/api/securityApi';

export const SAMPLE_TARGETS: SecurityTargetSummary[] = [
  { id: 't-1', targetId: 'finledger-pay', name: 'FinLedger Pay', language: 'node_ts' },
  { id: 't-2', targetId: 'docflow-vault-py', name: 'DocFlow Vault', language: 'python' },
];

export const SAMPLE_COVERAGE: WatchdogCoverageDto = {
  targets: [
    {
      targetId: 'finledger-pay',
      displayName: 'FinLedger Pay',
      language: 'node_ts',
      lockfiles: [
        {
          path: 'package-lock.json',
          ecosystem: 'npm',
          readable: true,
          prodPackages: 34,
          devPackages: 19,
        },
      ],
      healthy: true,
    },
    {
      targetId: 'docflow-vault-py',
      displayName: 'DocFlow Vault',
      language: 'python',
      lockfiles: [
        {
          path: 'uv.lock',
          ecosystem: 'pypi',
          readable: false,
          prodPackages: 0,
          devPackages: 0,
          error: 'ENOENT: uv.lock missing',
        },
      ],
      healthy: false,
    },
  ],
  totals: {
    targetsCount: 2,
    healthyTargetsCount: 1,
    prodPackagesCount: 34,
    devPackagesCount: 19,
    queuedAssessmentsCount: 2,
  },
};

export const SAMPLE_HISTORY: WatchdogPollRunDto[] = [
  {
    id: 'poll-1',
    trigger: 'manual',
    targetIds: ['finledger-pay'],
    packagesQueried: 34,
    advisoriesFetched: 4,
    actionableFound: 2,
    incidentsOpened: 1,
    queuedCount: 1,
    filteredDevOrUncalled: 2,
    skippedKnown: 1,
    truncated: true,
    completedAt: '2026-11-28T15:00:00.000Z',
  },
];

export const SAMPLE_RUNTIME: RuntimeStatusDto = {
  watchdog: { enabled: true, intervalMs: 900_000, inFlight: false, lastTick: null },
  anomaly: { enabled: true, windowSeconds: 120 },
  auditScheduler: { enabled: true, scheduledHour: 2 },
  gateway: { port: 4330, listening: true, servingTargetsCount: 2 },
  sandbox: { enabled: true },
  notifications: { inApp: true, slackConfigured: false },
};

export const SAMPLE_CONFIG: WatchdogConfigDto = {
  orgId: 'org-1',
  enabled: true,
  paused: false,
  osvEnabled: true,
  threatIntelEnabled: true,
  gitSyncEnabled: true,
  intervalMinutes: 15,
  minSeverity: 'HIGH',
  maxCampaignsPerTick: 4,
  lastTickAt: null,
  nextTickAt: null,
  updatedAt: '2026-11-28T15:00:00.000Z',
  updatedBy: 'user-1',
};
