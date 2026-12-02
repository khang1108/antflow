import type { SecurityTargetSummary } from "@/shared/api/policiesApi";
import { Button } from '@/shared/ui/Button';
import { DateTimePicker } from '@/shared/ui/DateTimePicker';
import { InsightCard } from '@/shared/ui/IslandCard';
import { Lock } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';
import { PolicyCanaryFields } from "./PolicyCanaryFields";

interface SignPolicyFormProps {
  handleSign: (e: FormEvent) => Promise<void>;
  targets: SecurityTargetSummary[];
  targetId: string;
  handleTargetChange: (nextTargetId: string) => void;
  INPUT_CLASS: "af-capsule-input w-full";
  setTargetId: Dispatch<SetStateAction<string>>;
  githubRepo: string;
  setGithubRepo: Dispatch<SetStateAction<string>>;
  expiresAtLocal: string;
  setExpiresAtLocal: Dispatch<SetStateAction<string>>;
  level2Enabled: boolean;
  setLevel2Enabled: Dispatch<SetStateAction<boolean>>;
  protectedPathsText: string;
  setProtectedPathsText: Dispatch<SetStateAction<string>>;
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
  isOrgAdmin: boolean;
  submitting: boolean;
}

export function SignPolicyForm({
  handleSign,
  targets,
  targetId,
  handleTargetChange,
  INPUT_CLASS,
  setTargetId,
  githubRepo,
  setGithubRepo,
  expiresAtLocal,
  setExpiresAtLocal,
  level2Enabled,
  setLevel2Enabled,
  protectedPathsText,
  setProtectedPathsText,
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
  isOrgAdmin,
  submitting,
}: SignPolicyFormProps) {
  return (
    <section className="af-island p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <h2 className="text-xs font-semibold text-zinc-100">Sign Autonomy Policy</h2>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-[0.72rem] text-zinc-400">
          <Lock className="h-3 w-3 text-emerald-400" />
          Allowed action: <span className="font-mono text-zinc-200">open_draft_pr</span>
        </span>
      </div>

      <form onSubmit={handleSign} className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="block text-[0.75rem] font-medium text-zinc-400">Target ID</span>
          {targets.length > 0 ? (
            <select
              value={targetId}
              onChange={(e) => handleTargetChange(e.target.value)}
              className={INPUT_CLASS}
            >
              {targets.map((t) => (
                <option key={t.id} value={t.targetId}>
                  {t.targetId} {t.githubRepo ? `(${t.githubRepo})` : ''}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="minibank-mobile"
              className={INPUT_CLASS}
            />
          )}
        </label>

        <label className="space-y-1">
          <span className="block text-[0.75rem] font-medium text-zinc-400">
            GitHub Repository (owner/repo)
          </span>
          <input
            type="text"
            value={githubRepo}
            onChange={(e) => setGithubRepo(e.target.value)}
            placeholder="org/minibank-mobile"
            className={`${INPUT_CLASS} font-mono`}
          />
        </label>

        <label className="space-y-1">
          <span className="block text-[0.75rem] font-medium text-zinc-400">Branch Prefix</span>
          <input
            type="text"
            value="antflow/fix-"
            readOnly
            className="af-capsule-input w-full cursor-not-allowed font-mono text-zinc-400 opacity-75"
          />
        </label>

        <label className="space-y-1">
          <span className="block text-[0.75rem] font-medium text-zinc-400">Expires At</span>
          <DateTimePicker
            value={expiresAtLocal}
            onChange={setExpiresAtLocal}
            className={INPUT_CLASS}
          />
        </label>

        <PolicyCanaryFields
          level2Enabled={level2Enabled}
          setLevel2Enabled={setLevel2Enabled}
          protectedPathsText={protectedPathsText}
          setProtectedPathsText={setProtectedPathsText}
          INPUT_CLASS={INPUT_CLASS}
          stepsText={stepsText}
          setStepsText={setStepsText}
          holdSeconds={holdSeconds}
          setHoldSeconds={setHoldSeconds}
          minRequests={minRequests}
          setMinRequests={setMinRequests}
          max5xxDelta={max5xxDelta}
          setMax5xxDelta={setMax5xxDelta}
          maxP95Ratio={maxP95Ratio}
          setMaxP95Ratio={setMaxP95Ratio}
          maxBizDrop={maxBizDrop}
          setMaxBizDrop={setMaxBizDrop}
        />

        <div className="sm:col-span-2">
          <InsightCard
            tone="neutral"
            icon={<Lock className="h-3.5 w-3.5" />}
            title="Branch Protection Guardrail"
          >
            Requires active branch protection with review enforcement on the base branch;
            otherwise verified findings fall back to human approval.
          </InsightCard>
        </div>

        <div className="flex justify-end border-t border-dashed border-[var(--border-subtle-strong)] pt-3 sm:col-span-2">
          <Button
            type="submit"
            variant="primary"
            disabled={!isOrgAdmin || submitting}
            title={isOrgAdmin ? undefined : 'org_admin required'}
          >
            {submitting ? 'Signing…' : 'Sign Policy'}
          </Button>
        </div>
      </form>
    </section>
  );
}
