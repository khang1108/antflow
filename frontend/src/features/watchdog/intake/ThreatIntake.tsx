import { ThreatBulletinForm } from '@/features/watchdog/intake/ThreatBulletinForm';
import {
  type CuratedThreatPresetDto
} from '@/shared/api/securityApi';
import { StatusPill } from '@/shared/ui/StatusPill';
import type { Dispatch, SetStateAction } from 'react';

interface ThreatIntakeProps {
  curatedPresets: CuratedThreatPresetDto[];
  isOrgAdmin: boolean;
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

export function ThreatIntake({
  curatedPresets,
  isOrgAdmin,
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
}: ThreatIntakeProps) {
  return (
    <div className="space-y-4">
      {curatedPresets.length > 0 && (
        <div className="space-y-2">
          <div className="text-[0.75rem] font-medium text-zinc-400">
            One-Click Emerging Threat Presets (2025–2026)
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {curatedPresets.map((preset) => (
              <button
                key={preset.presetKey}
                type="button"
                disabled={!isOrgAdmin || submittingBulletin}
                onClick={() => void handleRunPreset(preset.presetKey)}
                className="af-subcard p-3 text-left transition hover:border-zinc-600 disabled:opacity-60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[0.75rem] font-semibold text-zinc-100">
                    {preset.bulletinKey}
                  </span>
                  <StatusPill status={preset.severity} subtle />
                </div>
                <div className="mt-1 line-clamp-1 text-[0.7rem] text-zinc-400">
                  {preset.title}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <ThreatBulletinForm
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
        isOrgAdmin={isOrgAdmin}
        submittingBulletin={submittingBulletin}
      />
    </div>
  );
}
