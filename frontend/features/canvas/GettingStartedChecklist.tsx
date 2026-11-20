import { useState } from 'react';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { WorkforceEdge, WorkforceNode } from './types';

interface GettingStartedChecklistProps {
  nodes: WorkforceNode[];
  edges: WorkforceEdge[];
  hasRunSession: boolean;
  onGoToRun: () => void;
}

export function GettingStartedChecklist({
  nodes,
  edges,
  hasRunSession,
  onGoToRun,
}: GettingStartedChecklistProps) {
  const [collapsed, setCollapsed] = useState(false);

  const agentCount = nodes.filter((n) => n.data.kind === 'agent').length;
  const triggerIds = new Set(
    nodes.filter((n) => n.data.kind === 'trigger').map((n) => n.id),
  );
  const agentIds = new Set(
    nodes.filter((n) => n.data.kind === 'agent').map((n) => n.id),
  );

  const hasMultipleAgents = agentCount >= 2;
  const hasConnectedAgents = edges.some(
    (e) => agentIds.has(e.source) && (agentIds.has(e.target) || nodes.some((n) => n.id === e.target)),
  );
  const hasConfiguredWhen = nodes.some(
    (n) => n.data.kind === 'agent' && Boolean(n.data.whenToCall?.trim()),
  );
  const hasTriggerConnected = edges.some(
    (e) => triggerIds.has(e.source) && agentIds.has(e.target),
  );

  const steps = [
    { label: 'Add multiple agents', done: hasMultipleAgents },
    { label: 'Connect agents together', done: hasConnectedAgents },
    { label: 'Configure "When to call this" agent', done: hasConfiguredWhen },
    { label: 'Connect assignment trigger to agent', done: hasTriggerConnected },
    { label: 'Run a session in the "Run" tab', done: hasRunSession, action: onGoToRun },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const progressPct = Math.round((completedCount / steps.length) * 100);

  return (
    <div className="w-64 rounded-xl border border-[#26344c] bg-[#0e1729]/95 p-3.5 shadow-2xl backdrop-blur">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="text-xs font-semibold text-[#edf3ff]">
          Getting started checklist
        </span>
        {collapsed ? (
          <ChevronDown className="h-4 w-4 text-[#8898b3]" />
        ) : (
          <ChevronUp className="h-4 w-4 text-[#8898b3]" />
        )}
      </button>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1c2a42]">
        <div
          className="h-full rounded-full bg-[#4bd4ac] transition-[width] duration-[200ms] ease-[var(--ease-out)] motion-reduce:transition-none"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {!collapsed && (
        <ul className="mt-3 space-y-2.5">
          {steps.map((step, idx) => (
            <li key={step.label} className="flex items-center gap-2.5 text-[11px]">
              <span
                className={cn(
                  'grid h-5 w-5 flex-none place-items-center rounded-full border text-[10px] font-bold',
                  step.done
                    ? 'border-[#4bd4ac] bg-[#4bd4ac] text-[#0a1020]'
                    : 'border-[#4bd4ac]/60 text-[#4bd4ac]',
                )}
              >
                {step.done ? <Check className="h-3 w-3 stroke-[3]" /> : idx + 1}
              </span>
              {step.action ? (
                <button
                  type="button"
                  onClick={step.action}
                  className="text-left text-[#c7d3e4] hover:text-[#4bd4ac] hover:underline"
                >
                  {step.label}
                </button>
              ) : (
                <span className={step.done ? 'text-[#edf3ff]' : 'text-[#8898b3]'}>
                  {step.label}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
