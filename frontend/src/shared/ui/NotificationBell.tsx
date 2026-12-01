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
  return 'bg-zinc-400';
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface NotificationBellProps {
  placement?: 'bottom-right' | 'top-left' | 'right-end';
  variant?: 'topbar' | 'rail';
}

const POPOVER_POSITION_CLASS: Record<NonNullable<NotificationBellProps['placement']>, string> = {
  'bottom-right': 'top-full right-0 mt-2 origin-top-right',
  'top-left': 'bottom-full left-0 mb-2 origin-bottom-left',
  'right-end': 'bottom-0 left-full ml-3 origin-bottom-left',
};

export function NotificationBell({
  placement = 'bottom-right',
  variant = 'topbar',
}: NotificationBellProps) {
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
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'relative flex items-center justify-center rounded-full border transition-colors',
          variant === 'rail' ? 'h-10 w-10' : 'h-9 w-9',
          open
            ? 'border-zinc-500 bg-zinc-100 text-zinc-950'
            : 'border-[var(--border-input)] bg-[#18181f] text-zinc-400 hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-100',
        )}
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[0.65rem] font-semibold text-white tabular-nums ring-2 ring-[#111116]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className={cn(
            'popover-enter fixed z-50 w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-[22px] border border-[var(--border-input)] bg-[#121217] shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.05)] sm:absolute',
            'max-sm:bottom-16 max-sm:left-3',
            POPOVER_POSITION_CLASS[placement],
          )}
        >
          <div className="flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] px-4 py-3">
            <span className="text-xs font-semibold text-zinc-100">Notifications</span>
            <span className="inline-flex items-center gap-1 text-[0.75rem] text-zinc-400 tabular-nums">
              <CheckCheck className="h-3 w-3" />
              {unreadCount} unread
            </span>
          </div>

          <div className="max-h-80 divide-y divide-dashed divide-[var(--border-subtle-strong)] overflow-y-auto p-1.5">
            {notifications.length === 0 ? (
              <div className="px-4 py-7 text-center text-xs text-zinc-400">
                No security notifications yet.
              </div>
            ) : (
              notifications.map((item) => {
                const isUnread = item.readAt === null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleSelectNotification(item)}
                    className={cn(
                      'flex w-full items-start gap-2.5 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[#1b1b23]',
                      isUnread && 'bg-[#17171e]',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                        severityDotClass(item.severity),
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium text-zinc-100">
                          {item.title}
                        </span>
                        <span className="shrink-0 text-[0.6875rem] text-zinc-400 tabular-nums">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[0.75rem] text-zinc-400">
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
