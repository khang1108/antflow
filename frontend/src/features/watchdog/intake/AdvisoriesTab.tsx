import { AdvisoryExplorerPanel } from '@/features/watchdog/AdvisoryExplorerPanel';
import { ThreatBulletins } from '@/features/watchdog/components/ThreatBulletins';
import { AdvisoryLookupResult } from '@/features/watchdog/intake/AdvisoryLookupResult';
import { ManualSignalIntake } from '@/features/watchdog/intake/ManualSignalIntake';
import { SignalSourcesTab } from '@/features/watchdog/model/signalIntake';
import { VexStatementsPanel } from '@/features/watchdog/VexStatementsPanel';
import type { AdvisoryRecordSummary, ImportAdvisoryResponse } from '@/shared/api/incidentsApi';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  type CuratedThreatPresetDto,
  type ThreatBulletinDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';

interface AdvisoriesTabProps {
  activeTab: SignalSourcesTab;
  bulletins: ThreatBulletinDto[];
  openIncident: (incidentId: string) => void;
  setManualTab: Dispatch<SetStateAction<"osv" | "threat">>;
  manualTab: "osv" | "threat";
  handleLookupAdvisory: (e: React.FormEvent) => Promise<void>;
  lookupAdvisoryId: string;
  setLookupAdvisoryId: Dispatch<SetStateAction<string>>;
  setError: Dispatch<SetStateAction<string | null>>;
  selectedTargetIds: string[];
  setSelectedTargetIds: Dispatch<SetStateAction<string[]>>;
  targets: SecurityTargetSummary[];
  toggleTargetSelection: (targetId: string) => void;
  error: string | null;
  isOrgAdmin: boolean;
  submitting: boolean;
  showRawOsvDisclosure: boolean;
  setShowRawOsvDisclosure: Dispatch<SetStateAction<boolean>>;
  handleSubmitRawOsv: (e: React.FormEvent) => Promise<void>;
  rawJson: string;
  setRawJson: Dispatch<SetStateAction<string>>;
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

export function AdvisoriesTab({
  activeTab,
  bulletins,
  openIncident,
  setManualTab,
  manualTab,
  handleLookupAdvisory,
  lookupAdvisoryId,
  setLookupAdvisoryId,
  setError,
  selectedTargetIds,
  setSelectedTargetIds,
  targets,
  toggleTargetSelection,
  error,
  isOrgAdmin,
  submitting,
  showRawOsvDisclosure,
  setShowRawOsvDisclosure,
  handleSubmitRawOsv,
  rawJson,
  setRawJson,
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
}: AdvisoriesTabProps) {
  return (
    <div role="tabpanel" hidden={activeTab !== 'advisories'} className={activeTab === 'advisories' ? 'space-y-5' : 'hidden'}>
      <ThreatBulletins
        bulletins={bulletins}
        openIncident={openIncident}
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <ManualSignalIntake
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
        />

        <div className="space-y-5">
          {result && (
            <AdvisoryLookupResult
              result={result}
              openIncident={openIncident}
            />
          )}

          <AdvisoryExplorerPanel
            advisories={advisories}
            targets={targets}
            onOpenIncident={openIncident}
          />

          <VexStatementsPanel onOpenIncident={openIncident} />
        </div>
      </div>
    </div>
  );
}
