import { RawOsvIntake } from '@/features/watchdog/intake/RawOsvIntake';
import { TargetScopeFields } from '@/features/watchdog/intake/TargetScopeFields';
import { QUICK_ADVISORY_SAMPLES } from '@/features/watchdog/model/signalIntake';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  Search
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface AdvisoryLookupProps {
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
}

export function AdvisoryLookup({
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
}: AdvisoryLookupProps) {
  return (
    <div className="space-y-4" data-testid="osv-cve-lookup-panel">
      <form onSubmit={(e) => void handleLookupAdvisory(e)} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-[0.75rem] font-medium text-zinc-400">
            1-Click CVE / GHSA ID Lookup
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              aria-label="CVE or GHSA advisory ID"
              value={lookupAdvisoryId}
              onChange={(e) => setLookupAdvisoryId(e.target.value)}
              placeholder="GHSA-jf85-cpcp-j695 or CVE-2024-29041"
              className="af-capsule-input w-full pl-9 font-mono"
            />
          </div>
        </label>

        <div className="space-y-1.5">
          <span className="text-[0.72rem] text-zinc-400">Quick sample IDs:</span>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_ADVISORY_SAMPLES.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  setLookupAdvisoryId(sample.id);
                  setError(null);
                }}
                className="rounded-full border border-[var(--border-input)] bg-[#16161c] px-2.5 py-1 font-mono text-[0.6875rem] text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <TargetScopeFields
          selectedTargetIds={selectedTargetIds}
          setSelectedTargetIds={setSelectedTargetIds}
          targets={targets}
          toggleTargetSelection={toggleTargetSelection}
        />

        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            disabled={!isOrgAdmin || submitting || !lookupAdvisoryId.trim()}
            title={isOrgAdmin ? undefined : 'org_admin required'}
          >
            {submitting ? 'Looking up OSV…' : 'Lookup & Assess'}
          </Button>
        </div>
      </form>

      <RawOsvIntake
        showRawOsvDisclosure={showRawOsvDisclosure}
        setShowRawOsvDisclosure={setShowRawOsvDisclosure}
        handleSubmitRawOsv={handleSubmitRawOsv}
        rawJson={rawJson}
        setRawJson={setRawJson}
        submitting={submitting}
      />
    </div>
  );
}
