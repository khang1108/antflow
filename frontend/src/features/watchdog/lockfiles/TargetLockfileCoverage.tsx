import type {
  WatchdogCoverageDto
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';

interface TargetLockfileCoverageProps {
  coverage: WatchdogCoverageDto;
  scanningTargetId: string | null;
  isOrgAdmin: boolean;
  onScanTarget: (targetId: string) => void;
}

export function TargetLockfileCoverage({
  coverage,
  scanningTargetId,
  isOrgAdmin,
  onScanTarget,
}: TargetLockfileCoverageProps) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {coverage.targets.map((target) => {
        const isScanning = scanningTargetId === target.targetId;
        const hasIssue =
          !target.healthy ||
          target.lockfiles.length === 0 ||
          target.lockfiles.some((lf) => !lf.readable || Boolean(lf.error));

        return (
          <div
            key={target.targetId}
            data-testid={`coverage-target-${target.targetId}`}
            className="af-subcard flex flex-col justify-between gap-2.5 p-3.5 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {hasIssue ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                  <span className="truncate font-semibold text-zinc-100">
                    {target.displayName}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[0.6875rem] text-zinc-400">
                  <span className="truncate">{target.targetId}</span>
                  <span>·</span>
                  <span>{target.language}</span>
                </div>
              </div>

              <Button
                variant="secondary"
                size="xs"
                disabled={!isOrgAdmin || scanningTargetId !== null}
                title={
                  isOrgAdmin
                    ? `Poll OSV advisories for ${target.targetId}`
                    : 'org_admin required'
                }
                onClick={() => onScanTarget(target.targetId)}
              >
                <RefreshCw className={`h-3 w-3 ${isScanning ? 'animate-spin' : ''}`} />
                {isScanning ? 'Scanning…' : 'Scan Target'}
              </Button>
            </div>

            {target.lockfiles.length === 0 ? (
              <div className="rounded-xl border border-amber-400/25 bg-amber-400/5 px-2.5 py-1.5 font-mono text-[0.7rem] text-amber-300">
                Missing lockfile — OSV lockfile watch inactive
              </div>
            ) : (
              <div className="space-y-1">
                {target.lockfiles.map((lf) => (
                  <div
                    key={`${target.targetId}:${lf.path}`}
                    className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[#25252d] bg-[#121217] px-2.5 py-1.5 font-mono text-[0.6875rem]"
                  >
                    <span className="truncate text-zinc-300">
                      {lf.path}{' '}
                      <span className="text-zinc-400">({lf.ecosystem})</span>
                    </span>
                    {lf.readable && !lf.error ? (
                      <span className="text-zinc-400 tabular-nums">
                        {lf.prodPackages} prod / {lf.devPackages} dev
                      </span>
                    ) : (
                      <span className="text-amber-300">{lf.error ?? 'unreadable'}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
