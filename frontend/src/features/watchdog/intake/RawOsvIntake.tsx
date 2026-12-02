import { TEXTAREA_CLASS } from '@/features/watchdog/model/signalIntake';
import { Button } from '@/shared/ui/Button';
import {
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface RawOsvIntakeProps {
  showRawOsvDisclosure: boolean;
  setShowRawOsvDisclosure: Dispatch<SetStateAction<boolean>>;
  handleSubmitRawOsv: (e: React.FormEvent) => Promise<void>;
  rawJson: string;
  setRawJson: Dispatch<SetStateAction<string>>;
  submitting: boolean;
}

export function RawOsvIntake({
  showRawOsvDisclosure,
  setShowRawOsvDisclosure,
  handleSubmitRawOsv,
  rawJson,
  setRawJson,
  submitting,
}: RawOsvIntakeProps) {
  return (
    <div className="border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
      <button
        type="button"
        aria-expanded={showRawOsvDisclosure}
        onClick={() => setShowRawOsvDisclosure((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-200"
      >
        <span>Advanced: Paste Raw OSV JSON</span>
        {showRawOsvDisclosure ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>

      {showRawOsvDisclosure && (
        <form
          onSubmit={(e) => void handleSubmitRawOsv(e)}
          data-testid="raw-osv-disclosure-form"
          className="mt-3 space-y-3"
        >
          <label className="block space-y-1.5">
            <span className="text-[0.75rem] font-medium text-zinc-400">
              OSV Advisory JSON
            </span>
            <textarea
              rows={10}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              placeholder='{"id":"GHSA-...","affected":[...]}'
              className={TEXTAREA_CLASS}
            />
          </label>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="secondary"
              disabled={submitting || !rawJson.trim()}
            >
              {submitting ? 'Assessing Exposure…' : 'Import & Assess'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
