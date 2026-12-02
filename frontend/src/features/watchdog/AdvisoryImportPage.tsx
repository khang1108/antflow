import { SignalSourcesView } from '@/features/watchdog/components/SignalSourcesView';
import { useAdvisoryDraft } from '@/features/watchdog/hooks/useAdvisoryDraft';
import { useSignalSourcesActions } from '@/features/watchdog/hooks/useSignalSourcesActions';
import { useSignalSourcesLoading } from '@/features/watchdog/hooks/useSignalSourcesLoading';
import { useThreatBulletinDraft } from '@/features/watchdog/hooks/useThreatBulletinDraft';
import { useWatchdogConfigState } from '@/features/watchdog/hooks/useWatchdogConfigState';
import { SignalSourcesTab } from '@/features/watchdog/model/signalIntake';
import { AdvisoryImportPageProps } from '@/features/watchdog/model/signalSourcesProps';
import {
  type AdvisoryRecordSummary
} from '@/shared/api/incidentsApi';
import { type SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  type AuditScheduleMode,
  type CuratedThreatPresetDto,
  type RuntimeStatusDto,
  type ThreatBulletinDto,
  type WatchdogCoverageDto,
  type WatchdogPollRunDto,
  type WatchdogTickDto
} from '@/shared/api/securityApi';
import { useAppStore } from '@/store/useAppStore';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useState } from 'react';

export function AdvisoryImportPage({
  initialCoverage = null,
  initialHistory = [],
  initialTargets = [],
  initialAdvisories = [],
  initialRuntimeStatus = null,
  initialWatchdogConfig = null,
  initialRawDisclosureOpen = false,
  initialSelectedTargetIds = [],
  initialLookupAdvisoryId = '',
}: AdvisoryImportPageProps) {
  const [activeTab, setActiveTab] = useState<SignalSourcesTab>(() =>
    initialRawDisclosureOpen || initialLookupAdvisoryId ? 'advisories' : 'watchdog',
  );
  const advisoryDraft = useAdvisoryDraft(
    initialLookupAdvisoryId,
    initialRawDisclosureOpen,
    initialSelectedTargetIds,
  );
  const [advisories, setAdvisories] = useState<AdvisoryRecordSummary[]>(initialAdvisories);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditRunId, setAuditRunId] = useState<string | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusDto | null>(initialRuntimeStatus);
  const [lastTick, setLastTick] = useState<WatchdogTickDto | null>(
    initialRuntimeStatus?.watchdog.lastTick ?? null,
  );
  const [pollingWatchdog, setPollingWatchdog] = useState(false);
  const [scanningTargetId, setScanningTargetId] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<WatchdogCoverageDto | null>(initialCoverage);
  const [coverageLoading, setCoverageLoading] = useState(initialCoverage === null);
  const [coverageError, setCoverageError] = useState<string | null>(null);
  const [pollHistory, setPollHistory] = useState<WatchdogPollRunDto[]>(initialHistory);
  const [targets, setTargets] = useState<SecurityTargetSummary[]>(initialTargets);
  const [schedules, setSchedules] = useState<Record<string, AuditScheduleMode>>({});
  const [savingScheduleFor, setSavingScheduleFor] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const watchdogSettings = useWatchdogConfigState(initialWatchdogConfig);
  const [bulletins, setBulletins] = useState<ThreatBulletinDto[]>([]);
  const [curatedPresets, setCuratedPresets] = useState<CuratedThreatPresetDto[]>([]);
  const [manualTab, setManualTab] = useState<'osv' | 'threat'>('osv');
  const bulletinDraft = useThreatBulletinDraft();
  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setIncidentFilter = useIncidentsStore((s) => s.setFilter);
  const setRoute = useAppStore((s) => s.setRoute);
  const authSession = useAppStore((s) => s.authSession);
  const showToast = useAppStore((s) => s.showToast);
  const isOrgAdmin = (authSession?.principal.roles ?? []).includes('org_admin');

  const { loadAdvisories, loadCoverageAndHistory } = useSignalSourcesLoading({
    setAdvisories,
    setCoverage,
    setPollHistory,
    setCoverageError,
    setCoverageLoading,
    setRuntimeStatus,
    setLastTick,
    setTargets,
    setSchedules,
    setWatchdogConfig: watchdogSettings.setWatchdogConfig,
    setBulletins,
    setCuratedPresets,
    advisoryDraft,
  });
  const actions = useSignalSourcesActions({
    setPollingWatchdog,
    setPollError,
    setLastTick,
    loadAdvisories,
    loadCoverageAndHistory,
    showToast,
    setScanningTargetId,
    setSavingScheduleFor,
    setScheduleError,
    schedules,
    setSchedules,
    setSavingConfig: watchdogSettings.setSavingConfig,
    setWatchdogConfig: watchdogSettings.setWatchdogConfig,
    setRunningWatchdogNow: watchdogSettings.setRunningWatchdogNow,
    setBulletins,
    setBulletinError: bulletinDraft.setBulletinError,
    setSubmittingBulletin: bulletinDraft.setSubmittingBulletin,
    bulletinKey: bulletinDraft.bulletinKey,
    bulletinTitle: bulletinDraft.bulletinTitle,
    bulletinSeverity: bulletinDraft.bulletinSeverity,
    bulletinCwe: bulletinDraft.bulletinCwe,
    bulletinSummary: bulletinDraft.bulletinSummary,
    setBulletinKey: bulletinDraft.setBulletinKey,
    setBulletinTitle: bulletinDraft.setBulletinTitle,
    setBulletinSummary: bulletinDraft.setBulletinSummary,
    setSelectedTargetIds: advisoryDraft.setSelectedTargetIds,
    lookupAdvisoryId: advisoryDraft.lookupAdvisoryId,
    setError: advisoryDraft.setError,
    setResult: advisoryDraft.setResult,
    setSubmitting: advisoryDraft.setSubmitting,
    selectedTargetIds: advisoryDraft.selectedTargetIds,
    rawJson: advisoryDraft.rawJson,
    selectIncident,
    setRoute,
    setIncidentFilter,
  });
  const scheduledTargetsCount = Object.values(schedules).filter((mode) => mode !== 'off').length;

  return (
    <SignalSourcesView
      setManualTab={setManualTab}
      setShowRawOsvDisclosure={advisoryDraft.setShowRawOsvDisclosure}
      setRawJson={advisoryDraft.setRawJson}
      isOrgAdmin={isOrgAdmin}
      setAuditModalOpen={setAuditModalOpen}
      auditModalOpen={auditModalOpen}
      setAuditRunId={setAuditRunId}
      setActiveTab={setActiveTab}
      activeTab={activeTab}
      coverage={coverage}
      pollHistory={pollHistory}
      runtimeStatus={runtimeStatus}
      watchdogConfig={watchdogSettings.watchdogConfig}
      scheduledTargetsCount={scheduledTargetsCount}
      scanningTargetId={scanningTargetId}
      coverageLoading={coverageLoading}
      coverageError={coverageError}
      handleScanTarget={actions.handleScanTarget}
      auditRunId={auditRunId}
      openIncident={actions.openIncident}
      viewAuditIncidents={actions.viewAuditIncidents}
      savingConfig={watchdogSettings.savingConfig}
      handleUpdateWatchdogConfig={actions.handleUpdateWatchdogConfig}
      pollingWatchdog={pollingWatchdog}
      handlePollWatchdog={actions.handlePollWatchdog}
      runningWatchdogNow={watchdogSettings.runningWatchdogNow}
      handleRunWatchdogNow={actions.handleRunWatchdogNow}
      lastTick={lastTick}
      pollError={pollError}
      targets={targets}
      schedules={schedules}
      savingScheduleFor={savingScheduleFor}
      handleScheduleChange={actions.handleScheduleChange}
      scheduleError={scheduleError}
      bulletins={bulletins}
      manualTab={manualTab}
      handleLookupAdvisory={actions.handleLookupAdvisory}
      lookupAdvisoryId={advisoryDraft.lookupAdvisoryId}
      setLookupAdvisoryId={advisoryDraft.setLookupAdvisoryId}
      setError={advisoryDraft.setError}
      selectedTargetIds={advisoryDraft.selectedTargetIds}
      setSelectedTargetIds={advisoryDraft.setSelectedTargetIds}
      toggleTargetSelection={actions.toggleTargetSelection}
      error={advisoryDraft.error}
      submitting={advisoryDraft.submitting}
      showRawOsvDisclosure={advisoryDraft.showRawOsvDisclosure}
      handleSubmitRawOsv={actions.handleSubmitRawOsv}
      rawJson={advisoryDraft.rawJson}
      curatedPresets={curatedPresets}
      submittingBulletin={bulletinDraft.submittingBulletin}
      handleRunPreset={actions.handleRunPreset}
      handleSubmitBulletin={actions.handleSubmitBulletin}
      bulletinKey={bulletinDraft.bulletinKey}
      setBulletinKey={bulletinDraft.setBulletinKey}
      bulletinSeverity={bulletinDraft.bulletinSeverity}
      setBulletinSeverity={bulletinDraft.setBulletinSeverity}
      bulletinCwe={bulletinDraft.bulletinCwe}
      setBulletinCwe={bulletinDraft.setBulletinCwe}
      bulletinTitle={bulletinDraft.bulletinTitle}
      setBulletinTitle={bulletinDraft.setBulletinTitle}
      bulletinSummary={bulletinDraft.bulletinSummary}
      setBulletinSummary={bulletinDraft.setBulletinSummary}
      bulletinError={bulletinDraft.bulletinError}
      result={advisoryDraft.result}
      advisories={advisories}
    />
  );
}

export type { AdvisoryImportPageProps } from './model/signalSourcesProps';
