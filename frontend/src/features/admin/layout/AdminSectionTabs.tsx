import type { Dispatch, SetStateAction } from 'react';

interface AdminSectionTabsProps {
  adminTab: "runtime" | "llm" | "github";
  setAdminTab: Dispatch<SetStateAction<"runtime" | "llm" | "github">>;
}

export function AdminSectionTabs({ adminTab, setAdminTab }: AdminSectionTabsProps) {
  return (
    <div className="af-island flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
      <div role="tablist" aria-label="Admin portal sections" className="af-pill-tabs">
        {(
          [
            { id: 'runtime', label: 'Runtime & Channels' },
            { id: 'llm', label: 'AI Model Providers' },
            { id: 'github', label: 'GitHub Connection' },
          ] as const
        ).map((tab) => {
          const selected = adminTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setAdminTab(tab.id)}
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
