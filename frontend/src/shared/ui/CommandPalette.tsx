import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { NAV_ITEMS } from '@/app/navigation';
import { useWorkforceStore } from '@/store/useWorkforceStore';

export function CommandPalette() {
  const open = useWorkforceStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkforceStore((s) => s.setCommandPaletteOpen);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const workers = useWorkforceStore((s) => s.workers);

  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!open);
        setQuery('');
      } else if (event.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matchedNav = NAV_ITEMS.filter((item) =>
    item.label.toLowerCase().includes(q),
  );
  const matchedWorkers = workers.filter((w) =>
    `${w.name} ${w.role} ${w.department}`.toLowerCase().includes(q),
  );

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-start justify-center bg-black/75 p-4 pt-24 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-lg overflow-hidden rounded-[24px] border border-[var(--border-input)] bg-[#121217] shadow-[0_24px_64px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.05)]"
      >
        <div className="flex items-center gap-2.5 border-b border-dashed border-[var(--border-subtle-strong)] px-4 py-3">
          <Search className="h-4 w-4 text-zinc-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view or response team member..."
            className="w-full rounded-md bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/45"
          />
          <kbd className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 text-xs">
          {matchedNav.length > 0 && (
            <div className="mb-2">
              <div className="px-3 py-1 text-[0.6875rem] font-medium tracking-wider text-zinc-400 uppercase">
                Views
              </div>
              {matchedNav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setRoute(item.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-zinc-300 transition-colors hover:bg-[#1c1c24] hover:text-zinc-100"
                >
                  <item.icon className="h-3.5 w-3.5 text-zinc-400" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          )}

          {matchedWorkers.length > 0 && (
            <div>
              <div className="px-3 py-1 text-[0.6875rem] font-medium tracking-wider text-zinc-400 uppercase">
                Response Team
              </div>
              {matchedWorkers.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    selectWorker(w.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-zinc-300 transition-colors hover:bg-[#1c1c24] hover:text-zinc-100"
                >
                  <span className="truncate">
                    <strong className="font-medium text-zinc-100">{w.name}</strong>
                    <span className="text-zinc-400"> · {w.role}</span>
                  </span>
                  <span className="ml-2 shrink-0 text-[0.6875rem] text-zinc-400">{w.department}</span>
                </button>
              ))}
            </div>
          )}

          {matchedNav.length === 0 && matchedWorkers.length === 0 && (
            <div className="px-3 py-6 text-center text-xs text-zinc-400">
              No matching views or workers.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
