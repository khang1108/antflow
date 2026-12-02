import { type RuntimeStatusDto } from '@/shared/api/securityApi';
import { StatusPill } from '@/shared/ui/StatusPill';

interface AdminRuntimeStatusProps {
  runtimeStatus: RuntimeStatusDto | null;
}

export function AdminRuntimeStatus({ runtimeStatus }: AdminRuntimeStatusProps) {
  return (
    <section
      data-testid="admin-runtime-status"
      className="af-island space-y-4 p-5"
    >
      <div className="border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <h2 className="text-sm font-semibold text-zinc-100">Runtime Subsystems &amp; Notification Channels</h2>
        <p className="mt-0.5 text-[0.75rem] text-zinc-400">
          Live control-plane readiness across P4 signal sources, Shield Gateway, Docker sandbox, and outbox channels.
        </p>
      </div>
      {runtimeStatus ? (
        <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div className="af-subcard p-3.5">
            <dt className="text-[0.75rem] text-zinc-400">OSV Watchdog (Flow A)</dt>
            <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
              <span>Every {Math.round(runtimeStatus.watchdog.intervalMs / 60_000)}m</span>
              <StatusPill status={runtimeStatus.watchdog.enabled ? 'active' : 'off'} subtle />
            </dd>
          </div>
          <div className="af-subcard p-3.5">
            <dt className="text-[0.75rem] text-zinc-400">Flow C Anomaly Monitor</dt>
            <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
              <span>{runtimeStatus.anomaly.windowSeconds}s window</span>
              <StatusPill status={runtimeStatus.anomaly.enabled ? 'active' : 'off'} subtle />
            </dd>
          </div>
          <div className="af-subcard p-3.5">
            <dt className="text-[0.75rem] text-zinc-400">Audit Scheduler (Flow B)</dt>
            <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
              <span>0{runtimeStatus.auditScheduler.scheduledHour}:00 server time</span>
              <StatusPill status={runtimeStatus.auditScheduler.enabled ? 'active' : 'off'} subtle />
            </dd>
          </div>
          <div className="af-subcard p-3.5">
            <dt className="text-[0.75rem] text-zinc-400">Shield Gateway</dt>
            <dd className="mt-1 flex items-center justify-between gap-2 font-mono text-zinc-200">
              <span className="truncate">
                127.0.0.1:{runtimeStatus.gateway.port}
                {typeof runtimeStatus.gateway.servingTargetsCount === 'number' && (
                  <span className="text-zinc-400">
                    {' '}
                    · {runtimeStatus.gateway.servingTargetsCount}{' '}
                    {runtimeStatus.gateway.servingTargetsCount === 1 ? 'target' : 'targets'}
                  </span>
                )}
              </span>
              <StatusPill
                status={
                  runtimeStatus.gateway.listening
                    ? runtimeStatus.gateway.servingTargetsCount
                      ? 'active'
                      : 'connected'
                    : 'off'
                }
                subtle
              />
            </dd>
          </div>
          <div className="af-subcard p-3.5">
            <dt className="text-[0.75rem] text-zinc-400">Docker Sandbox</dt>
            <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
              <span>--network=none</span>
              <StatusPill status={runtimeStatus.sandbox.enabled ? 'active' : 'off'} subtle />
            </dd>
          </div>
          <div className="af-subcard p-3.5">
            <dt className="text-[0.75rem] text-zinc-400">Notification Channels</dt>
            <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
              <span>In-App active</span>
              <span className={runtimeStatus.notifications.slackConfigured ? 'text-emerald-400' : 'text-zinc-400'}>
                {runtimeStatus.notifications.slackConfigured ? 'Slack configured' : 'Slack not configured'}
              </span>
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-xs text-zinc-400">Loading runtime subsystem status…</p>
      )}
    </section>
  );
}
