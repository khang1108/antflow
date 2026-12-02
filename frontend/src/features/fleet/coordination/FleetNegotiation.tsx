import {
  getIncidentDepartmentOptions,
  getIncidentReplyDraft,
  updateIncidentReplyDraft,
  type IncidentReplyDraft,
} from '@/features/fleet/coordinationDrafts';
import {
  type FleetIncident,
  type NegotiationMessageKind
} from '@/shared/api/fleetCoordinationApi';
import { Button } from '@/shared/ui/Button';
import {
  MessageSquare
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface FleetNegotiationProps {
  incidents: FleetIncident[];
  replyDrafts: Record<string, IncidentReplyDraft>;
  handleNegotiateReply: (incident: FleetIncident) => Promise<void>;
  setReplyDrafts: Dispatch<SetStateAction<Record<string, IncidentReplyDraft>>>;
}

export function FleetNegotiation({
  incidents,
  replyDrafts,
  handleNegotiateReply,
  setReplyDrafts,
}: FleetNegotiationProps) {
  return (
    <section
      data-testid="fleet-incidents-negotiation-panel"
      className="af-island p-5"
    >
      <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
        <MessageSquare className="h-3.5 w-3.5 text-[#fb923c]" />
        Active Multi-Repo Incidents &amp; Peer Negotiation ({incidents.length})
      </h2>
      <div className="space-y-4">
        {incidents.map((inc) => {
          const draft = getIncidentReplyDraft(replyDrafts, inc);
          const departmentOptions = getIncidentDepartmentOptions(inc);
          return (
            <div
              key={inc.id}
              data-testid={`fleet-incident-${inc.id}`}
              className="af-subcard space-y-3 p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-zinc-100">{inc.title}</span>
                  <span className="ml-2 font-mono text-[0.76rem] text-zinc-400">{inc.id}</span>
                </div>
                <span className="rounded-full border border-[#fb923c]/30 bg-[#fb923c]/10 px-2.5 py-0.5 font-mono text-[0.76rem] text-[#fb923c]">
                  {inc.status}
                </span>
              </div>

              <div className="max-h-72 space-y-1.5 overflow-y-auto border-l border-dashed border-[#2c2c35] pl-3 pr-1">
                {inc.negotiationThread.map((msg) => (
                  <div key={msg.id} className="text-zinc-300">
                    <span className="font-mono text-[0.76rem] text-[#fb923c]">
                      [{msg.fromDepartmentId} · {msg.kind}]
                    </span>{' '}
                    <span>{msg.body}</span>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleNegotiateReply(inc);
                }}
                className="flex flex-wrap items-center gap-2 pt-1"
              >
                <select
                  aria-label={`Sender department for ${inc.id}`}
                  value={draft.fromDepartmentId}
                  onChange={(e) =>
                    setReplyDrafts((prev) =>
                      updateIncidentReplyDraft(prev, inc, {
                        fromDepartmentId: e.target.value,
                      }),
                    )
                  }
                  className="af-capsule-select h-8 font-mono"
                >
                  {departmentOptions.map((deptId) => (
                    <option key={deptId} value={deptId}>
                      {deptId}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`Reply kind for ${inc.id}`}
                  value={draft.replyKind}
                  onChange={(e) =>
                    setReplyDrafts((prev) =>
                      updateIncidentReplyDraft(prev, inc, {
                        replyKind: e.target.value as NegotiationMessageKind,
                      }),
                    )
                  }
                  className="af-capsule-select h-8 font-mono"
                >
                  <option value="proposal">proposal</option>
                  <option value="ack">ack</option>
                  <option value="counter">counter</option>
                  <option value="agreed">agreed</option>
                </select>
                <input
                  value={draft.replyBody}
                  onChange={(e) =>
                    setReplyDrafts((prev) =>
                      updateIncidentReplyDraft(prev, inc, {
                        replyBody: e.target.value,
                      }),
                    )
                  }
                  placeholder="Peer negotiation message…"
                  className="af-capsule-input h-8 min-w-[200px] flex-1"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={draft.replyBusy}
                >
                  Send
                </Button>
              </form>
            </div>
          );
        })}
      </div>
    </section>
  );
}
