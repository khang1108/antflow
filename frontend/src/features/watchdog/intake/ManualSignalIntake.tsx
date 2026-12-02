import { AdvisoryLookup } from '@/features/watchdog/intake/AdvisoryLookup';
import { ThreatIntake } from '@/features/watchdog/intake/ThreatIntake';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  type CuratedThreatPresetDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';

interface ManualSignalIntakeProps {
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
}

export function ManualSignalIntake({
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
}: ManualSignalIntakeProps) {
  return (
    <div className="af-island space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <div>
          <h2 className="text-xs font-semibold text-zinc-100">Manual Signal Intake</h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-400">
            Look up a CVE / GHSA advisory by ID or hunt an emerging threat pattern.
          </p>
        </div>
        <div className="af-pill-tabs text-[0.75rem]">
          <button
            type="button"
            onClick={() => setManualTab('osv')}
            className={`rounded-full px-3 py-1 font-medium transition-colors ${manualTab === 'osv'
              ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
              : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-200'
              }`}
          >
            OSV &amp; CVE Lookup
          </button>
          <button
            type="button"
            onClick={() => setManualTab('threat')}
            className={`rounded-full px-3 py-1 font-medium transition-colors ${manualTab === 'threat'
              ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
              : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-200'
              }`}
          >
            Threat Pattern Hunting
          </button>
        </div>
      </div>

      {manualTab === 'osv' ? (
        <AdvisoryLookup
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
        />
      ) : (
        <ThreatIntake
          curatedPresets={curatedPresets}
          isOrgAdmin={isOrgAdmin}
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
      )}
    </div>
  );
}
