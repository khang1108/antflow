import { CODE_TEXTAREA_CLASS } from '@/features/repositories/onboarding/formClasses';
import {
  KeyRound,
  ShieldCheck
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface EnvironmentFieldsProps {
  isEditMode: boolean;
  existingEnvKeys: string[];
  clearEnv: boolean;
  setClearEnv: Dispatch<SetStateAction<boolean>>;
  setEnvText: Dispatch<SetStateAction<string>>;
  envText: string;
  clearSystemEnv: boolean;
  setClearSystemEnv: Dispatch<SetStateAction<boolean>>;
  systemEnvText: string;
  setSystemEnvText: Dispatch<SetStateAction<string>>;
}

export function EnvironmentFields({
  isEditMode,
  existingEnvKeys,
  clearEnv,
  setClearEnv,
  setEnvText,
  envText,
  clearSystemEnv,
  setClearSystemEnv,
  systemEnvText,
  setSystemEnvText,
}: EnvironmentFieldsProps) {
  return (
    <section className="af-subcard space-y-2.5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
          <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
          <span>3. Sandbox Environment Variables (`.env`)</span>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
          <ShieldCheck className="h-3 w-3 text-emerald-400" />
          AES-256-GCM Vaulted · Secret-Blind
        </span>
      </div>

      {isEditMode && existingEnvKeys.length > 0 && !clearEnv && (
        <div className="space-y-2 rounded-xl border border-[var(--border-subtle-strong)] bg-[#121217] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-zinc-400">
            <span>
              Currently vaulted keys ({existingEnvKeys.length}) — leave textarea blank to keep
              unchanged:
            </span>
            <button
              type="button"
              onClick={() => {
                setClearEnv(true);
                setEnvText('');
              }}
              className="text-rose-400 underline hover:text-rose-300"
            >
              Clear vaulted .env
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {existingEnvKeys.map((key) => (
              <span
                key={key}
                className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
              >
                {key}=••••••••
              </span>
            ))}
          </div>
        </div>
      )}

      {isEditMode && clearEnv && (
        <div className="flex items-center justify-between rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[0.75rem] text-amber-200">
          <span>Vaulted .env variables will be cleared when you save.</span>
          <button
            type="button"
            onClick={() => setClearEnv(false)}
            className="underline hover:text-white"
          >
            Undo
          </button>
        </div>
      )}

      <textarea
        aria-label="Sandbox .env variables"
        rows={4}
        spellCheck={false}
        disabled={clearEnv}
        value={envText}
        onChange={(e) => setEnvText(e.target.value)}
        placeholder={
          'PORT=3001\nDATABASE_URL=sqlite:///tmp/sandbox.db\nLEDGER_SERVICE_URL=http://mopay-ledger:3002\nINTERNAL_SIGNING_SECRET=sandbox-test-secret'
        }
        className={CODE_TEXTAREA_CLASS}
      />

      {isEditMode && (
        <div className="space-y-1.5 pt-2" data-testid="system-env-overlay">
          <div className="flex items-center justify-between gap-2 text-[0.75rem]">
            <span className="text-zinc-300">System .env overlay</span>
            <label className="inline-flex items-center gap-1.5 text-zinc-500">
              <input type="checkbox" checked={clearSystemEnv} onChange={(e) => setClearSystemEnv(e.target.checked)} /> Clear stored overlay
            </label>
          </div>
          <p className="text-[0.6875rem] text-zinc-500">System-only .env overlay (e.g. peer URLs). Vaulted and write-only; leave empty to keep existing.</p>
          <textarea
            aria-label="System .env overlay"
            rows={3}
            spellCheck={false}
            disabled={clearSystemEnv}
            value={systemEnvText}
            onChange={(e) => setSystemEnvText(e.target.value)}
            placeholder={'LEDGER_SERVICE_URL=http://ledger:3002'}
            className={CODE_TEXTAREA_CLASS}
          />
        </div>
      )}
    </section>
  );
}
