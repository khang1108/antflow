import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import type { Notification } from '@contracts/index';
import { notificationsApi } from '@/shared/api/policiesApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { cn } from '@/shared/lib/cn';

function severityDotClass(severity: Notification['severity']): string {
  if (severity === 'CRITICAL') return 'bg-rose-400';
  if (severity === 'HIGH') return 'bg-amber-400';
  return 'bg-sky-400';
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function NotificationBell() {
  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setRoute = useWorkforceStore((s) => s.setRoute);

  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      try {
        const list = await notificationsApi.list({ limit: 20 });
        if (!cancelled) setNotifications(list);
      } catch {
        // Ignore when backend session is not active
      }
    }

    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 30_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const unreadCount = notifications.filter((n) => n.readAt === null).length;

  async function handleSelectNotification(item: Notification) {
    if (item.readAt === null) {
      try {
        const updated = await notificationsApi.markRead(item.id);
        setNotifications((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      } catch {
        // Navigate even if markRead fails
      }
    }
    setOpen(false);
    selectIncident(item.incidentId);
    setRoute('incident-command');
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Notifications"
        onClick={() => setOpen((prev) => !prev)}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#243656] bg-[#0e1729] text-[#b4c6e0] transition hover:border-[#3d5a8a] hover:text-[#edf3ff]"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        // The bell sits at the bottom of the sidebar: open upward and to the right so the
        // panel stays inside the viewport (same placement as the sidebar UserMenu).
        <div className="absolute bottom-full left-0 z-50 mb-2 w-80 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-[#2d4163] bg-[#0e1729] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#1d2d4a] px-3.5 py-2.5">
            <span className="text-xs font-semibold text-[#edf3ff]">Notifications</span>
            <span className="inline-flex items-center gap-1 text-[10px] text-[#8c9eb6]">
              <CheckCheck className="h-3 w-3" />
              {unreadCount} unread
            </span>
          </div>

          <div className="max-h-80 divide-y divide-[#18253d] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[#8c9eb6]">
                No security notifications yet.
              </div>
            ) : (
              notifications.map((item) => {
                const isUnread = item.readAt === null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNotification(item)}
                    className={cn(
                      'flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition hover:bg-[#152238]',
                      isUnread && 'bg-[#121e33]',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                        severityDotClass(item.severity),
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[#edf3ff]">
                          {item.title}
                        </span>
                        <span className="shrink-0 text-[10px] text-[#6d82a3]">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-[#9cb0cc]">
                        {item.summary}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
