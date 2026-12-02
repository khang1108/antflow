import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import type { Dispatch, SetStateAction } from 'react';

interface ThreatBulletinFormProps {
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
  isOrgAdmin: boolean;
  submittingBulletin: boolean;
}

export function ThreatBulletinForm({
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
  isOrgAdmin,
  submittingBulletin,
}: ThreatBulletinFormProps) {
  return (
    <form onSubmit={(e) => void handleSubmitBulletin(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block space-y-1">
          <span className="text-[0.75rem] font-medium text-zinc-400">Bulletin Key</span>
          <input
            type="text"
            value={bulletinKey}
            onChange={(e) => setBulletinKey(e.target.value)}
            placeholder="CVE-2025-29927"
            className="af-capsule-input w-full font-mono"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[0.75rem] font-medium text-zinc-400">Severity</span>
          <select
            value={bulletinSeverity}
            onChange={(e) =>
              setBulletinSeverity(
                e.target.value as 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW',
              )
            }
            className="af-capsule-select w-full font-mono"
          >
            <option value="CRITICAL">CRITICAL</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="LOW">LOW</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-[0.75rem] font-medium text-zinc-400">CWE</span>
          <input
            type="text"
            value={bulletinCwe}
            onChange={(e) => setBulletinCwe(e.target.value)}
            placeholder="CWE-287"
            className="af-capsule-input w-full font-mono"
          />
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-[0.75rem] font-medium text-zinc-400">Title</span>
        <input
          type="text"
          value={bulletinTitle}
          onChange={(e) => setBulletinTitle(e.target.value)}
          placeholder="Middleware Subrequest Header Auth Bypass"
          className="af-capsule-input w-full"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[0.75rem] font-medium text-zinc-400">
          Attack Mechanism / Research Summary
        </span>
        <textarea
          rows={4}
          value={bulletinSummary}
          onChange={(e) => setBulletinSummary(e.target.value)}
          placeholder="Describe the attack pattern, header/parser differential, or race condition..."
          className="w-full rounded-2xl border border-[var(--border-input)] bg-[var(--bg-input)] p-3.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/45 focus-visible:border-zinc-400"
        />
      </label>

      {bulletinError && <InlineAlert tone="danger">{bulletinError}</InlineAlert>}

      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          disabled={!isOrgAdmin || submittingBulletin || !bulletinSummary.trim()}
        >
          {submittingBulletin ? 'Hunting Targets…' : 'Distill & Hunt Targets'}
        </Button>
      </div>
    </form>
  );
}
