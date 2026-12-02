import { AuditRunPanel } from '@/features/watchdog/AuditRunPanel';
import { ScheduledAudits } from '@/features/watchdog/components/ScheduledAudits';
import { SignalSourcesHeader } from '@/features/watchdog/components/SignalSourcesHeader';
import { SignalSourcesTabs } from '@/features/watchdog/components/SignalSourcesTabs';
import { WatchdogControlCenter } from '@/features/watchdog/components/WatchdogControlCenter';
import { GatewayMonitorPanel } from '@/features/watchdog/GatewayMonitorPanel';
import { AdvisoriesTab } from '@/features/watchdog/intake/AdvisoriesTab';
import { SignalSourcesViewProps } from '@/features/watchdog/model/signalSourcesViewProps';
import { NewSecurityAuditModal } from '@/features/watchdog/NewSecurityAuditModal';
import { WatchdogCoverageStrip } from '@/features/watchdog/WatchdogCoverageStrip';

export function SignalSourcesView({
  setManualTab,
  setShowRawOsvDisclosure,
  setRawJson,
  isOrgAdmin,
  setAuditModalOpen,
  auditModalOpen,
  setAuditRunId,
  setActiveTab,
  activeTab,
  coverage,
  pollHistory,
  runtimeStatus,
  watchdogConfig,
  scheduledTargetsCount,
  scanningTargetId,
  coverageLoading,
  coverageError,
  handleScanTarget,
  auditRunId,
  openIncident,
  viewAuditIncidents,
  savingConfig,
  handleUpdateWatchdogConfig,
  pollingWatchdog,
  handlePollWatchdog,
  runningWatchdogNow,
  handleRunWatchdogNow,
  lastTick,
  pollError,
  targets,
  schedules,
  savingScheduleFor,
  handleScheduleChange,
  scheduleError,
  bulletins,
  manualTab,
  handleLookupAdvisory,
  lookupAdvisoryId,
  setLookupAdvisoryId,
  setError,
  selectedTargetIds,
  setSelectedTargetIds,
  toggleTargetSelection,
  error,
  submitting,
  showRawOsvDisclosure,
  handleSubmitRawOsv,
  rawJson,
  curatedPresets,
  submittingBulletin,
  handleRunPreset,
  handleSubmitBulletin,
  bulletinKey,
  setBulletinKey,
  bulletinSeverity,
  setBulletinSeverity,
  bulletinCwe,
  setBulletinCwe,
  bulletinTitle,
  setBulletinTitle,
  bulletinSummary,
  setBulletinSummary,
  bulletinError,
  result,
  advisories,
}: SignalSourcesViewProps) {
  return (
    <div className="space-y-6">
      <SignalSourcesHeader
        setManualTab={setManualTab}
        setShowRawOsvDisclosure={setShowRawOsvDisclosure}
        setRawJson={setRawJson}
        isOrgAdmin={isOrgAdmin}
        setAuditModalOpen={setAuditModalOpen}
      />

      <NewSecurityAuditModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
        onAuditCreated={(id) => {
          setAuditRunId(id);
          setActiveTab('runtime');
        }}
      />

      <SignalSourcesTabs
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />

      <div role="tabpanel" hidden={activeTab !== 'advisories'} className={activeTab === 'advisories' ? 'space-y-5' : 'hidden'}>
      </div>

      <div role="tabpanel" hidden={activeTab !== 'watchdog'} className={activeTab === 'watchdog' ? 'space-y-5' : 'hidden'}>
        <WatchdogCoverageStrip
          coverage={coverage}
          history={pollHistory}
          runtimeStatus={runtimeStatus}
          watchdogConfig={watchdogConfig}
          scheduledTargetsCount={scheduledTargetsCount}
          isOrgAdmin={isOrgAdmin}
          scanningTargetId={scanningTargetId}
          loading={coverageLoading}
          error={coverageError}
          onScanTarget={(id) => void handleScanTarget(id)}
        />
      </div>

      <div role="tabpanel" hidden={activeTab !== 'runtime'} className={activeTab === 'runtime' ? 'space-y-5' : 'hidden'}>
        <AuditRunPanel
          auditRunId={auditRunId}
          onOpenIncident={openIncident}
          onViewAuditIncidents={viewAuditIncidents}
        />
      </div>

      <div role="tabpanel" hidden={activeTab !== 'watchdog'} className={activeTab === 'watchdog' ? 'space-y-5' : 'hidden'}>
        <WatchdogControlCenter
          watchdogConfig={watchdogConfig}
          isOrgAdmin={isOrgAdmin}
          savingConfig={savingConfig}
          handleUpdateWatchdogConfig={handleUpdateWatchdogConfig}
          pollingWatchdog={pollingWatchdog}
          handlePollWatchdog={handlePollWatchdog}
          runningWatchdogNow={runningWatchdogNow}
          handleRunWatchdogNow={handleRunWatchdogNow}
          lastTick={lastTick}
          pollError={pollError}
        />

        <ScheduledAudits
          runtimeStatus={runtimeStatus}
          targets={targets}
          schedules={schedules}
          isOrgAdmin={isOrgAdmin}
          savingScheduleFor={savingScheduleFor}
          handleScheduleChange={handleScheduleChange}
          scheduleError={scheduleError}
        />
      </div>

      <div role="tabpanel" hidden={activeTab !== 'runtime'} className={activeTab === 'runtime' ? 'space-y-5' : 'hidden'}>
        <GatewayMonitorPanel onOpenIncident={openIncident} />
      </div>

      <AdvisoriesTab
        activeTab={activeTab}
        bulletins={bulletins}
        openIncident={openIncident}
        setManualTab={setManualTab}
        manualTab={manualTab}
        handleLookupAdvisory={handleLookupAdvisory}
        lookupAdvisoryId={lookupAdvisoryId}
        setLookupAdvisoryId={setLookupAdvisoryId}
        setError={setError}
        selectedTargetIds={selectedTargetIds}
        setSelectedTargetIds={setSelectedTargetIds}
        targets={targets}
        toggleTargetSelection={toggleTargetSelection}
        error={error}
        isOrgAdmin={isOrgAdmin}
        submitting={submitting}
        showRawOsvDisclosure={showRawOsvDisclosure}
        setShowRawOsvDisclosure={setShowRawOsvDisclosure}
        handleSubmitRawOsv={handleSubmitRawOsv}
        rawJson={rawJson}
        setRawJson={setRawJson}
        curatedPresets={curatedPresets}
        submittingBulletin={submittingBulletin}
        handleRunPreset={handleRunPreset}
        handleSubmitBulletin={handleSubmitBulletin}
        bulletinKey={bulletinKey}
        setBulletinKey={setBulletinKey}
        bulletinSeverity={bulletinSeverity}
        setBulletinSeverity={setBulletinSeverity}
        bulletinCwe={bulletinCwe}
        setBulletinCwe={setBulletinCwe}
        bulletinTitle={bulletinTitle}
        setBulletinTitle={setBulletinTitle}
        bulletinSummary={bulletinSummary}
        setBulletinSummary={setBulletinSummary}
        bulletinError={bulletinError}
        result={result}
        advisories={advisories}
      />
    </div>
  );
}
