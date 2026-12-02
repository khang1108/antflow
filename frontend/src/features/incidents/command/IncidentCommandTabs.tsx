import type { IncidentShieldState } from '@/features/incidents/blocks/useIncidentShield';
import type { CommandTab } from '@/features/incidents/command/incidentCommandState';
import { cn } from '@/shared/lib/cn';
import type { Dispatch, SetStateAction } from 'react';

interface IncidentCommandTabsProps {
  shield: IncidentShieldState | null;
  evidenceCount: number;
  traceCount: number;
  activeTab: CommandTab;
  setActiveTab: Dispatch<SetStateAction<CommandTab>>;
}

export function IncidentCommandTabs({ shield, evidenceCount, traceCount, activeTab, setActiveTab }: IncidentCommandTabsProps) {
  return (
    <div className="af-pill-tabs">
      {(
        [
          { id: 'summary', label: 'Summary & Remediation', count: null },
          { id: 'shield', label: 'Containment & Canary', count: shield ? shield.actions.length + shield.rollouts.length : 0 },
          { id: 'evidence', label: 'Exploit Evidence', count: evidenceCount },
          { id: 'trace', label: 'Agent Trace & Logs', count: traceCount },
        ] as const
      ).map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'relative flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
              active
                ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-200',
            )}
          >
            <span>{tab.label}</span>
            {tab.count !== null && tab.count > 0 && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[0.6875rem] tabular-nums',
                  active ? 'bg-zinc-900/15 text-zinc-900' : 'bg-[#23232c] text-zinc-400',
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
