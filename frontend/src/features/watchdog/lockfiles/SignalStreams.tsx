import type {
  RuntimeStatusDto,
  WatchdogConfigDto
} from '@/shared/api/securityApi';
import { StatusPill } from '@/shared/ui/StatusPill';
import {
  Clock,
  Radar,
  ShieldCheck
} from 'lucide-react';

interface SignalStreamsProps {
  watchdogConfig: WatchdogConfigDto | null;
  intervalMinutes: number;
  watchdogStreamStatus: "paused" | "active" | "off";
  scheduledTargetsCount: number;
  runtimeStatus: RuntimeStatusDto | null;
  auditStreamStatus: "active" | "off";
  shieldStreamStatus: "active" | "off" | "connected";
}

export function SignalStreams({
  watchdogConfig,
  intervalMinutes,
  watchdogStreamStatus,
  scheduledTargetsCount,
  runtimeStatus,
  auditStreamStatus,
  shieldStreamStatus,
}: SignalStreamsProps) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      <div className="af-subcard flex items-start justify-between gap-3 px-4 py-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <Radar className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span className="truncate">Dual-Radar Watchdog</span>
          </div>
          <p className="font-mono text-[0.7rem] text-zinc-400">
            OSV {watchdogConfig?.osvEnabled ?? true ? 'On' : 'Off'} · Threat{' '}
            {watchdogConfig?.threatIntelEnabled ?? true ? 'On' : 'Off'} · {intervalMinutes}m
          </p>
        </div>
        <StatusPill status={watchdogStreamStatus} />
      </div>

      <div className="af-subcard flex items-start justify-between gap-3 px-4 py-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
            <span className="truncate">Scheduled Code Audits</span>
          </div>
          <p className="font-mono text-[0.7rem] text-zinc-400">
            {scheduledTargetsCount} scheduled ·{' '}
            {String(runtimeStatus?.auditScheduler.scheduledHour ?? 2).padStart(2, '0')}:00
          </p>
        </div>
        <StatusPill status={auditStreamStatus} />
      </div>

      <div className="af-subcard flex items-start justify-between gap-3 px-4 py-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="truncate">Runtime Shield</span>
          </div>
          <p className="font-mono text-[0.7rem] text-zinc-400">
            :{runtimeStatus?.gateway.port ?? 4330} ({runtimeStatus?.gateway.servingTargetsCount ?? 0}{' '}
            serving) ·{' '}
            {runtimeStatus?.anomaly.enabled
              ? `${runtimeStatus.anomaly.windowSeconds}s window`
              : 'anomaly off'}
          </p>
        </div>
        <StatusPill status={shieldStreamStatus} />
      </div>
    </div>
  );
}
