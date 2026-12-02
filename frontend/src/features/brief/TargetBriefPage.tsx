import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import { useAppStore } from '@/store/useAppStore';
import {
  ArrowRight,
  Bug,
  CheckCircle2,
  FolderGit2,
  Network,
  ScanSearch,
  ShieldAlert,
  Terminal
} from 'lucide-react';
import { useState } from 'react';
import { TargetRepositoryCards } from "./components/TargetRepositoryCards";
import { PLANTED_CASES } from "./data/targetBriefData";

export function TargetBriefPage() {
  const setRoute = useAppStore((s) => s.setRoute);
  const [selectedCaseId, setSelectedCaseId] = useState<string>(PLANTED_CASES[0]!.id);
  const activeCase = PLANTED_CASES.find((c) => c.id === selectedCaseId) ?? PLANTED_CASES[0]!;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            PayMesh Target Brief
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            3-service fintech benchmark and 4 planted real-world vulnerabilities for judge review.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setRoute('fleet-graph')}>
            <Network className="h-3.5 w-3.5" />
            Fleet Graph
          </Button>
          <Button variant="primary" size="sm" onClick={() => setRoute('campaigns')}>
            <ScanSearch className="h-3.5 w-3.5" />
            Campaigns
          </Button>
        </div>
      </div>

      {/* Section 1: 3 Target Repositories */}
      <TargetRepositoryCards />

      {/* Section 2: 4 Planted Vulnerabilities */}
      <section className="af-island space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-4">
          <div className="flex items-center gap-2">
            <Bug className="h-4 w-4 text-rose-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              4 Planted Vulnerabilities
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PLANTED_CASES.map((c) => {
              const active = c.id === activeCase.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCaseId(c.id)}
                  className={cn(
                    'rounded-full border px-3 py-1 font-mono text-xs transition-colors',
                    active
                      ? 'border-zinc-200 bg-zinc-100 font-semibold text-zinc-950'
                      : 'border-[var(--border-input)] bg-[#16161d] text-zinc-300 hover:border-zinc-500 hover:text-white',
                  )}
                >
                  {c.caseLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Case Detail */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 font-mono text-[0.7rem] font-semibold',
                    activeCase.severity === 'CRITICAL'
                      ? 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                      : 'border-amber-400/30 bg-amber-400/10 text-amber-300',
                  )}
                >
                  {activeCase.severity}
                </span>
                <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.7rem] text-zinc-300">
                  {activeCase.reference}
                </span>
                <span className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 py-0.5 font-mono text-[0.7rem] text-sky-300">
                  {activeCase.target}
                </span>
              </div>
              <h3 className="pt-1 text-base font-semibold text-zinc-100">
                {activeCase.caseLabel} — {activeCase.title}
              </h3>
            </div>

            <Button variant="secondary" size="xs" onClick={() => setRoute('incidents')}>
              View Incidents <ArrowRight className="h-3 w-3" />
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div className="af-subcard space-y-1.5 p-4">
              <div className="flex items-center gap-1.5 text-[0.72rem] font-semibold tracking-wide text-zinc-400 uppercase">
                <FolderGit2 className="h-3.5 w-3.5 text-sky-400" />
                Business Flow &amp; Entrypoint
              </div>
              <p className="text-xs leading-relaxed text-zinc-200">{activeCase.businessFlow}</p>
            </div>

            <div className="af-subcard space-y-1.5 p-4">
              <div className="flex items-center gap-1.5 text-[0.72rem] font-semibold tracking-wide text-zinc-400 uppercase">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                Technical Root Cause
              </div>
              <p className="text-xs leading-relaxed text-zinc-200">{activeCase.rootCause}</p>
            </div>

            <div className="af-subcard space-y-1.5 p-4">
              <div className="flex items-center gap-1.5 text-[0.72rem] font-semibold tracking-wide text-zinc-400 uppercase">
                <Terminal className="h-3.5 w-3.5 text-rose-400" />
                Exploit &amp; Impact
              </div>
              <p className="text-xs leading-relaxed text-zinc-200">{activeCase.exploitImpact}</p>
            </div>

            <div className="af-subcard space-y-1.5 p-4">
              <div className="flex items-center gap-1.5 text-[0.72rem] font-semibold tracking-wide text-zinc-400 uppercase">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Expected Fix
              </div>
              <p className="text-xs leading-relaxed text-zinc-200">{activeCase.expectedFix}</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
