import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { NAV_ITEMS } from '@/app/navigation';
import { useWorkforceStore } from '@/store/useWorkforceStore';

export function CommandPalette() {
  const open = useWorkforceStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkforceStore((s) => s.setCommandPaletteOpen);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const selectSession = useWorkforceStore((s) => s.selectSession);
  const workers = useWorkforceStore((s) => s.workers);
  const sessions = useWorkforceStore((s) => s.sessions);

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
  const matchedSessions = sessions.filter((s) =>
    `${s.title} ${s.project}`.toLowerCase().includes(q),
  );

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-start justify-center bg-[#050a13]/75 pt-24 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#43516b] bg-[#101a2d] shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-[#1c2a42] px-4 py-3">
          <Search className="h-4 w-4 text-[#8898b3]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view, digital worker, or session..."
            className="w-full bg-transparent text-xs text-[#edf3ff] placeholder:text-[#72849f] focus:outline-none"
          />
          <kbd className="rounded border border-[#26344c] px-1.5 py-0.5 text-[10px] text-[#8898b3]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 text-xs">
          {matchedNav.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[10px] font-bold tracking-wider text-[#70819b] uppercase">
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
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[#c7d3e4] hover:bg-[#1a2740] hover:text-white"
                >
                  <item.icon className="h-4 w-4 text-[#9f8cff]" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          )}

          {matchedWorkers.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[10px] font-bold tracking-wider text-[#70819b] uppercase">
                Digital Workers
              </div>
              {matchedWorkers.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    selectWorker(w.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#c7d3e4] hover:bg-[#1a2740] hover:text-white"
                >
                  <span>
                    <strong className="text-[#edf3ff]">{w.name}</strong> · {w.role}
                  </span>
                  <span className="text-[10px] text-[#8898b3]">{w.department}</span>
                </button>
              ))}
            </div>
          )}

          {matchedSessions.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-bold tracking-wider text-[#70819b] uppercase">
                Sessions
              </div>
              {matchedSessions.slice(0, 5).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    selectSession(s.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#c7d3e4] hover:bg-[#1a2740] hover:text-white"
                >
                  <span className="truncate">{s.title}</span>
                  <span className="ml-2 shrink-0 text-[10px] text-[#8898b3]">
                    {s.project}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
