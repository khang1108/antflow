import type { Dispatch, SetStateAction } from 'react';

interface PolicyCanaryFieldsProps {
  level2Enabled: boolean;
  setLevel2Enabled: Dispatch<SetStateAction<boolean>>;
  protectedPathsText: string;
  setProtectedPathsText: Dispatch<SetStateAction<string>>;
  INPUT_CLASS: "af-capsule-input w-full";
  stepsText: string;
  setStepsText: Dispatch<SetStateAction<string>>;
  holdSeconds: string;
  setHoldSeconds: Dispatch<SetStateAction<string>>;
  minRequests: string;
  setMinRequests: Dispatch<SetStateAction<string>>;
  max5xxDelta: string;
  setMax5xxDelta: Dispatch<SetStateAction<string>>;
  maxP95Ratio: string;
  setMaxP95Ratio: Dispatch<SetStateAction<string>>;
  maxBizDrop: string;
  setMaxBizDrop: Dispatch<SetStateAction<string>>;
}

export function PolicyCanaryFields({
  level2Enabled,
  setLevel2Enabled,
  protectedPathsText,
  setProtectedPathsText,
  INPUT_CLASS,
  stepsText,
  setStepsText,
  holdSeconds,
  setHoldSeconds,
  minRequests,
  setMinRequests,
  max5xxDelta,
  setMax5xxDelta,
  maxP95Ratio,
  setMaxP95Ratio,
  maxBizDrop,
  setMaxBizDrop,
}: PolicyCanaryFieldsProps) {
  return (
    <fieldset className="af-subcard space-y-3 p-4 sm:col-span-2">
      <label className="flex items-center gap-2 text-xs text-zinc-200">
        <input type="checkbox" checked={level2Enabled} onChange={(e) => setLevel2Enabled(e.target.checked)} data-testid="policy-level2" />
        Level 2: run a staging canary for verified stateless fixes before opening the Draft PR
      </label>
      <p className="text-[0.75rem] text-zinc-400">Staging canary uses synthetic traffic only and attaches results to the Draft PR. Production merges and gateway blocks always require human approval.</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="col-span-2 space-y-1">
          <span className="block text-[0.75rem] font-medium text-zinc-400">Protected paths (force level 3; comma or newline)</span>
          <input type="text" value={protectedPathsText} onChange={(e) => setProtectedPathsText(e.target.value)} className={`${INPUT_CLASS} font-mono`} />
        </label>
        <details className="col-span-2 rounded-lg border border-[#24242d] bg-[var(--bg-input)] px-3 py-2">
          <summary className="cursor-pointer text-[0.75rem] font-medium text-zinc-300 select-none">
            Advanced canary thresholds
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Canary steps (%)</span>
              <input type="text" value={stepsText} onChange={(e) => setStepsText(e.target.value)} disabled={!level2Enabled} className={`${INPUT_CLASS} font-mono`} />
            </label>
            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Hold per step (s)</span>
              <input type="number" min={10} value={holdSeconds} onChange={(e) => setHoldSeconds(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
            </label>
            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Min requests per step</span>
              <input type="number" min={1} value={minRequests} onChange={(e) => setMinRequests(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
            </label>
            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Max 5xx increase (pp)</span>
              <input type="number" min={0} step="0.1" value={max5xxDelta} onChange={(e) => setMax5xxDelta(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
            </label>
            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Max p95 ratio (×)</span>
              <input type="number" min={1} step="0.1" value={maxP95Ratio} onChange={(e) => setMaxP95Ratio(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
            </label>
            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Max business success drop (pp)</span>
              <input type="number" min={0} step="0.1" value={maxBizDrop} onChange={(e) => setMaxBizDrop(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
            </label>
          </div>
        </details>
      </div>
    </fieldset>
  );
}
