import { SIGNAL_TABS, SignalSourcesTab } from '@/features/watchdog/model/signalIntake';
import type { Dispatch, SetStateAction } from 'react';

interface SignalSourcesTabsProps {
  activeTab: SignalSourcesTab;
  setActiveTab: Dispatch<SetStateAction<SignalSourcesTab>>;
}

export function SignalSourcesTabs({
  activeTab,
  setActiveTab,
}: SignalSourcesTabsProps) {
  return (
    <div className="af-island flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
      <div role="tablist" aria-label="Signal Sources sections" className="af-pill-tabs">
        {SIGNAL_TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${selected
                ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:bg-[var(--bg-surface)] hover:text-zinc-200'
                }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
