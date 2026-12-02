import { SignalSourcesTab } from '@/features/watchdog/model/signalIntake';
import type { AdvisoryRecordSummary, ImportAdvisoryResponse } from '@/shared/api/incidentsApi';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import type { UpdateWatchdogConfigInputDto } from '@/shared/api/securityApi';
import {
  type AuditScheduleMode,
  type CuratedThreatPresetDto,
  type RuntimeStatusDto,
  type ThreatBulletinDto,
  type WatchdogConfigDto,
  type WatchdogCoverageDto,
  type WatchdogPollRunDto,
  type WatchdogTickDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';

export interface SignalSourcesViewProps {
  setManualTab: Dispatch<SetStateAction<"osv" | "threat">>;
  setShowRawOsvDisclosure: Dispatch<SetStateAction<boolean>>;
  setRawJson: Dispatch<SetStateAction<string>>;
  isOrgAdmin: boolean;
  setAuditModalOpen: Dispatch<SetStateAction<boolean>>;
  auditModalOpen: boolean;
  setAuditRunId: Dispatch<SetStateAction<string | null>>;
  setActiveTab: Dispatch<SetStateAction<SignalSourcesTab>>;
  activeTab: SignalSourcesTab;
  coverage: WatchdogCoverageDto | null;
  pollHistory: WatchdogPollRunDto[];
  runtimeStatus: RuntimeStatusDto | null;
  watchdogConfig: WatchdogConfigDto | null;
  scheduledTargetsCount: number;
  scanningTargetId: string | null;
  coverageLoading: boolean;
  coverageError: string | null;
  handleScanTarget: (targetId: string) => Promise<void>;
  auditRunId: string | null;
  openIncident: (incidentId: string) => void;
  viewAuditIncidents: () => void;
  savingConfig: boolean;
  handleUpdateWatchdogConfig: (patch: UpdateWatchdogConfigInputDto) => Promise<void>;
  pollingWatchdog: boolean;
  handlePollWatchdog: () => Promise<void>;
  runningWatchdogNow: boolean;
  handleRunWatchdogNow: () => Promise<void>;
  lastTick: WatchdogTickDto | null;
  pollError: string | null;
  targets: SecurityTargetSummary[];
  schedules: Record<string, AuditScheduleMode>;
  savingScheduleFor: string | null;
  handleScheduleChange: (targetId: string, nextMode: AuditScheduleMode) => Promise<void>;
  scheduleError: string | null;
  bulletins: ThreatBulletinDto[];
  manualTab: "osv" | "threat";
  handleLookupAdvisory: (e: React.FormEvent) => Promise<void>;
  lookupAdvisoryId: string;
  setLookupAdvisoryId: Dispatch<SetStateAction<string>>;
  setError: Dispatch<SetStateAction<string | null>>;
  selectedTargetIds: string[];
  setSelectedTargetIds: Dispatch<SetStateAction<string[]>>;
  toggleTargetSelection: (targetId: string) => void;
  error: string | null;
  submitting: boolean;
  showRawOsvDisclosure: boolean;
  handleSubmitRawOsv: (e: React.FormEvent) => Promise<void>;
  rawJson: string;
  curatedPresets: CuratedThreatPresetDto[];
  submittingBulletin: boolean;
  handleRunPreset: (presetKey: string) => Promise<void>;
  handleSubmitBulletin: (e: React.FormEvent) => Promise<void>;
  bulletinKey: string;
  setBulletinKey: Dispatch<SetStateAction<string>>;
  bulletinSeverity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  setBulletinSeverity: Dispatch<SetStateAction<"CRITICAL" | "HIGH" | "MEDIUM" | "LOW">>;
  bulletinCwe: string;
  setBulletinCwe: Dispatch<SetStateAction<string>>;
  bulletinTitle: string;
  setBulletinTitle: Dispatch<SetStateAction<string>>;
  bulletinSummary: string;
  setBulletinSummary: Dispatch<SetStateAction<string>>;
  bulletinError: string | null;
  result: ImportAdvisoryResponse | null;
  advisories: AdvisoryRecordSummary[];
}
