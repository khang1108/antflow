import { useState } from 'react';
import { Activity, ArrowRight, Bot, Plus, ShieldAlert, ShieldCheck, TerminalSquare } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';
import { WorkerCard } from '@/features/workforce/WorkerCard';
import { NewSecurityAuditModal } from '@/features/sessions/NewSecurityAuditModal';

interface OverviewPageProps {
  onOpenNewWorker: () => void;
}

export function OverviewPage({ onOpenNewWorker }: OverviewPageProps) {
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const orgId = useWorkforceStore((s) => s.organization.id);
  const workers = useWorkforceStore((s) => s.workers);
  const sessions = useWorkforceStore((s) => s.sessions);
  const approvals = useWorkforceStore((s) => s.approvals);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectSession = useWorkforceStore((s) => s.selectSession);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const createSession = useWorkforceStore((s) => s.createSession);

  const activeWorkers = workers.filter((w) => w.lifecycle === 'active').length;
  const runningSessions = sessions.filter((s) => s.status === 'running').length;
  const pendingApprovals = approvals.filter((a) => a.state === 'pending');
  const departmentCount = new Set(workers.map((w) => w.department)).size;

  const stats = [
    {
      label: 'Digital workers',
      value: workers.length,
      foot: `Across ${departmentCount} departments`,
      icon: <Bot className="h-4 w-4 text-[#a18ef0]" />,
    },
    {
      label: 'Active workers',
      value: activeWorkers,
      foot: 'Qualified and active',
      icon: <Activity className="h-4 w-4 text-[#4bd4ac]" />,
    },
    {
      label: 'Running sessions',
      value: runningSessions,
      foot: 'Across all projects',
      icon: <TerminalSquare className="h-4 w-4 text-[#9f8cff]" />,
    },
    {
      label: 'Pending approvals',
      value: pendingApprovals.length,
      foot: 'Requires human decision',
      icon: <ShieldAlert className="h-4 w-4 text-[#f4be69]" />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Your digital workforce"
        subtitle="Manage roles, assignments, and activity across your digital workforce."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAuditModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#4d84ff] bg-[#1b2e4f] px-3.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#243c66]"
            >
              <ShieldCheck className="h-4 w-4 text-[#5a8dee]" />
              New Security Audit
            </button>
            <button
              type="button"
              onClick={onOpenNewWorker}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3.5 py-2 text-xs font-semibold text-[#0a1020] hover:bg-[#fb923c]"
            >
              <Plus className="h-4 w-4" />
              New worker
            </button>
          </div>
        }
      />

      <NewSecurityAuditModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
      />

      {(() => {
        const security = useWorkforceStore.getState().security;
        const confirmedCount = security.verifications.filter(
          (v) => v.verdict === 'CONFIRMED_EXPLOITABLE',
        ).length;
        const unsupportedCount = security.verifications.filter(
          (v) => v.verdict === 'UNSUPPORTED_RUNTIME',
        ).length;

        if (!security.activeSessionId && !security.sessionStatus) return null;

        return (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[13px] border border-[#2a3b59] bg-[#0d1729] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-[#5a8dee]" />
              <span className="font-semibold text-[#edf3ff]">
                ShieldOps Audit {security.activeSessionId ? `(${security.activeSessionId})` : ''}
              </span>
              {security.sessionStatus === 'queued' && (
                <span className="rounded-md border border-[#4a3b18] bg-[#2a210f] px-2 py-0.5 text-[11px] font-medium text-[#fbbf24]">
                  queued · Sandbox slot #{security.queuePosition ?? 1}
                </span>
              )}
              {security.sessionStatus === 'failed' && (
                <span className="rounded-md border border-[#5f3947] bg-[#2a1a24] px-2 py-0.5 text-[11px] font-medium text-[#ffc2c8]">
                  failed
                </span>
              )}
              {unsupportedCount > 0 && (
                <span className="rounded-md border border-[#4a3b18] bg-[#2a210f] px-2 py-0.5 text-[11px] font-medium text-[#fbbf24]">
                  UNSUPPORTED_RUNTIME ({unsupportedCount})
                </span>
              )}
              {security.sessionStatus === 'completed' && confirmedCount === 0 && (
                <span className="rounded-md border border-[#1f4a3c] bg-[#0f2922] px-2 py-0.5 text-[11px] font-medium text-[#6ee7b7]">
                  0 Confirmed Vulns
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setRoute('sessions')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7cb0ff] hover:text-white"
            >
              Inspect live audit <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })()}

      <div className="mb-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((item) => (
          <div
            key={item.label}
            className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-4"
          >
            <div className="flex items-center justify-between text-xs text-[#96a7c0]">
              <span>{item.label}</span>
              {item.icon}
            </div>
            <div className="my-2.5 text-[28px] font-semibold tracking-tight text-[#edf3ff]">
              {item.value}
            </div>
            <div className="text-[11px] text-[#7e90ad]">{item.foot}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.65fr_1fr]">
        <div className="overflow-hidden rounded-[13px] border border-[#26344c] bg-[#0e1729]">
          <div className="flex items-center justify-between border-b border-[#1c2a42] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#edf3ff]">Recent sessions</h2>
            <button
              type="button"
              onClick={() => setRoute('sessions')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a8b6cc] hover:text-white"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#1c2a42] text-[10px] font-bold tracking-wider text-[#788ba7] uppercase">
                <th className="px-5 py-3">Session</th>
                <th className="px-5 py-3">Worker</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {sessions.slice(0, 5).map((s) => {
                const worker = workers.find((w) => w.id === s.workerId);
                return (
                  <tr
                    key={s.id}
                    onClick={() => selectSession(s.id)}
                    className="cursor-pointer border-b border-[#1b2940] text-xs text-[#c7d3e4] last:border-b-0 hover:bg-[#152138]"
                  >
                    <td className="px-5 py-3.5">
                      <strong className="block text-[#e8effe]">{s.title}</strong>
                      <span className="mt-1 block text-[11px] text-[#8898b3]">{s.project}</span>
                    </td>
                    <td className="px-5 py-3.5">{worker?.name ?? '—'}</td>
                    <td className="px-5 py-3.5">
                      <StatusPill status={s.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="overflow-hidden rounded-[13px] border border-[#26344c] bg-[#0e1729]">
          <div className="flex items-center justify-between border-b border-[#1c2a42] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#edf3ff]">Human-in-control inbox</h2>
            <button
              type="button"
              onClick={() => setRoute('approvals')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a8b6cc] hover:text-white"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-4 p-5">
            {pendingApprovals.length > 0 ? (
              pendingApprovals.map((a) => {
                const worker = workers.find((w) => w.id === a.workerId);
                return (
                  <div key={a.id} className="flex gap-3 text-xs">
                    <span className="grid h-7 w-7 flex-none place-items-center rounded-full border border-[#504f89] bg-[#272d4d] text-[#b6acff]">
                      <ShieldAlert className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <strong className="block text-[#edf3ff]">{a.title}</strong>
                      <span className="mt-0.5 block text-[11px] text-[#8898b3]">
                        {worker?.name ?? 'Worker'} · {a.resourceScope.join(' · ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRoute('approvals')}
                        className="mt-2 rounded-lg border border-[#26344c] bg-[#121e34] px-2.5 py-1 text-[11px] font-semibold text-[#edf3ff] hover:bg-[#1c2a43]"
                      >
                        Review request
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-[#8898b3]">No pending decisions.</p>
            )}
            <div className="border-t border-[#1c2a42] pt-3 text-[11px] leading-relaxed text-[#9bacbf]">
              Every consequential action must have a traceable owner, scope and decision.
            </div>
          </div>
        </div>
      </div>

      <div className="mt-7 mb-3.5 flex items-center justify-between">
        <h2 className="text-base font-semibold text-[#edf3ff]">Workforce roster</h2>
        <button
          type="button"
          onClick={() => setRoute('workforce')}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#aa99ff] hover:underline"
        >
          Manage workers <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {workers.slice(0, 3).map((w) => (
          <WorkerCard
            key={w.id}
            worker={w}
            onViewProfile={selectWorker}
            onStartSession={(worker) =>
              createSession({
                orgId,
                workerId: worker.id,
                title: `New session with ${worker.name}`,
                project: 'General Operations',
              })
            }
          />
        ))}
      </div>
    </div>
  );
}
