import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PanelLeft, Search } from 'lucide-react';
import logoUrl from '../assets/Logo.png';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { approvalsApi } from '@/shared/api/policiesApi';
import { shieldApi } from '@/shared/api/shieldApi';
import { useShortcut } from '@/shared/shortcuts';
import { CommandPalette } from '@/shared/ui/CommandPalette';
import { NotificationBell } from '@/shared/ui/NotificationBell';
import { Toast } from '@/shared/ui/Toast';
import { UserMenu } from '@/shared/ui/UserMenu';
import { cn } from '@/shared/lib/cn';
import { NAV_ITEMS, ROUTE_TITLES } from './navigation';

const SIDEBAR_WIDTH_STORAGE_KEY = 'antflow-sidebar-width-v2';
const DEFAULT_SIDEBAR_WIDTH = 260;
const MIN_SIDEBAR_WIDTH = 220;
const MAX_SIDEBAR_WIDTH = 360;
const APPROVALS_POLL_INTERVAL_MS = 30_000;

async function fetchPendingApprovalsCount(): Promise<number> {
  const [securityApprovals, pendingContainments] = await Promise.all([
    approvalsApi.list(),
    shieldApi.listPendingContainment(),
  ]);
  return (
    securityApprovals.filter((a) => a.status === 'pending').length +
    pendingContainments.length
  );
}

function readInitialSidebarWidth(): number {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_SIDEBAR_WIDTH;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(parsed)));
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const route = useWorkforceStore((s) => s.route);
  const organization = useWorkforceStore((s) => s.organization);
  const principal = useWorkforceStore((s) => s.principal);
  const workers = useWorkforceStore((s) => s.workers);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const setCommandPaletteOpen = useWorkforceStore((s) => s.setCommandPaletteOpen);
  const signOut = useWorkforceStore((s) => s.signOut);
  const syncBackendWorkers = useWorkforceStore((s) => s.syncBackendWorkers);

  useEffect(() => {
    // Offline/preview mode keeps the local roster; the next mount retries.
    void syncBackendWorkers().catch(() => undefined);
  }, [organization.id, syncBackendWorkers]);

  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const approvalsReqSeqRef = useRef(0);
  const prevRouteRef = useRef(route);

  useEffect(() => {
    let cancelled = false;

    async function pollApprovals() {
      const reqId = ++approvalsReqSeqRef.current;
      try {
        const count = await fetchPendingApprovalsCount();
        if (!cancelled && reqId === approvalsReqSeqRef.current) {
          setPendingApprovalsCount(count);
        }
      } catch {
        // Ignore when offline or unauthenticated
      }
    }

    void pollApprovals();
    const timer = window.setInterval(() => {
      void pollApprovals();
    }, APPROVALS_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [organization.id]);

  useEffect(() => {
    const prevRoute = prevRouteRef.current;
    prevRouteRef.current = route;
    if (prevRoute === route || (route !== 'approvals' && prevRoute !== 'approvals')) {
      return;
    }

    let cancelled = false;
    const reqId = ++approvalsReqSeqRef.current;
    void fetchPendingApprovalsCount()
      .then((count) => {
        if (!cancelled && reqId === approvalsReqSeqRef.current) {
          setPendingApprovalsCount(count);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [route]);
  const isOffice = route === 'office';
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches,
  );
  const [sidebarWidth, setSidebarWidth] = useState<number>(readInitialSidebarWidth);
  const [isResizing, setIsResizing] = useState(false);
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => {
      setSidebarCollapsed(e.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarWidth]);

  const handleResizePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (sidebarCollapsed) return;
      event.preventDefault();
      dragStateRef.current = {
        startX: event.clientX,
        startWidth: sidebarWidth,
      };
      setIsResizing(true);

      const onPointerMove = (moveEvent: PointerEvent) => {
        const drag = dragStateRef.current;
        if (!drag) return;
        const nextWidth = Math.min(
          MAX_SIDEBAR_WIDTH,
          Math.max(MIN_SIDEBAR_WIDTH, Math.round(drag.startWidth + (moveEvent.clientX - drag.startX))),
        );
        setSidebarWidth(nextWidth);
      };

      const onPointerEnd = () => {
        dragStateRef.current = null;
        setIsResizing(false);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);
    },
    [sidebarCollapsed, sidebarWidth],
  );

  useShortcut({
    id: 'sidebar.toggle',
    keys: 'Mod+B',
    label: 'Toggle Sidebar',
    description: 'Collapse or expand the left navigation sidebar',
    category: 'Navigation',
    scope: 'global',
    handler: () => setSidebarCollapsed((prev) => !prev),
  });

  return (
    <div
      style={
        {
          '--sidebar-w': `${sidebarCollapsed ? 0 : sidebarWidth}px`,
        } as CSSProperties
      }
      className={cn(
        'grid grid-cols-[var(--sidebar-w)_minmax(0,1fr)] bg-[#09090b] motion-reduce:transition-none',
        isOffice ? 'h-dvh overflow-hidden' : 'min-h-dvh',
        isResizing
          ? 'select-none transition-none'
          : 'transition-[grid-template-columns] duration-[220ms] ease-[var(--ease-drawer)]',
      )}
    >
      <aside
        aria-hidden={sidebarCollapsed}
        className={cn(
          'sticky top-0 z-20 flex h-dvh flex-col border-r border-zinc-800/80 bg-[#0c0c0e] pt-3.5 pb-3 transition-opacity duration-[150ms] ease-[var(--ease-out)] motion-reduce:transition-none',
          sidebarCollapsed
            ? 'pointer-events-none overflow-hidden border-r-0 px-0 opacity-0'
            : 'px-2.5 opacity-100',
        )}
      >
        <div className="mb-4 flex shrink-0 items-center justify-between gap-2 px-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <img
              src={logoUrl}
              alt="AntFlow logo"
              className="h-7 w-7 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <strong className="block truncate text-[0.875rem] font-semibold tracking-tight text-zinc-100">
                AntFlow
              </strong>
              <small className="block truncate text-[0.6875rem] text-zinc-500">
                {organization.name}
              </small>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            title="Close sidebar (Ctrl/⌘ B)"
            aria-label="Close sidebar"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-800/70 hover:text-zinc-200"
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="mb-1.5 px-2 text-[0.6875rem] font-medium tracking-wider text-zinc-500 uppercase">
            Workspace
          </div>

          <nav className="grid gap-0.5">
            {NAV_ITEMS.map((item) => {
              const active =
                route === item.id ||
                (item.id === 'response-team' && route === 'profile') ||
                (item.id === 'incidents' && route === 'incident-command');
              const badge =
                item.id === 'approvals' && pendingApprovalsCount > 0
                  ? pendingApprovalsCount
                  : item.id === 'response-team'
                    ? workers.length
                    : null;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={cn(
                    'flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-xs font-medium transition-colors',
                    active
                      ? 'bg-zinc-800/90 text-zinc-100'
                      : 'text-zinc-400 hover:bg-zinc-800/45 hover:text-zinc-200',
                  )}
                >
                  <item.icon
                    className={cn(
                      'h-3.5 w-3.5 flex-none',
                      active ? 'text-zinc-100' : 'text-zinc-500',
                    )}
                  />
                  <span className="flex-1 truncate">{item.label}</span>
                  {badge !== null && (
                    <span
                      className={cn(
                        'min-w-[18px] rounded px-1.5 py-0.5 text-center text-[0.6875rem] tabular-nums',
                        item.id === 'approvals' && pendingApprovalsCount > 0
                          ? 'bg-amber-500/15 font-medium text-amber-300'
                          : active
                            ? 'bg-zinc-700/80 text-zinc-200'
                            : 'text-zinc-500',
                      )}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="shrink-0 border-t border-zinc-800/80 pt-2">
          <UserMenu
            displayName={principal.displayName}
            email={principal.email}
            initials={principal.initials}
            orgName={organization.name}
            placement="top-left"
            variant="sidebar-card"
            onOpenSettings={() => setRoute('settings')}
            onSignOut={() => void signOut()}
          />
        </div>

        {!sidebarCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuenow={sidebarWidth}
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            onPointerDown={handleResizePointerDown}
            onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
            title="Drag to resize sidebar (double-click to reset)"
            className="group absolute inset-y-0 -right-1 z-30 flex w-2 cursor-col-resize items-center justify-center"
          >
            <span
              className={cn(
                'h-full w-px transition-colors duration-[120ms]',
                isResizing
                  ? 'w-[2px] bg-zinc-400'
                  : 'bg-transparent group-hover:w-[2px] group-hover:bg-zinc-700',
              )}
            />
          </div>
        )}
      </aside>

      <div className="flex min-h-0 min-w-0 flex-col">
        <header className="sticky top-0 z-10 flex h-13 shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#09090b]/90 px-5 backdrop-blur-sm lg:px-8">
          <div className="flex min-w-0 items-center gap-2 text-xs text-zinc-400">
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Open sidebar (Ctrl/⌘ B)"
                aria-label="Open sidebar"
                className="group relative mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-md border border-transparent transition-colors hover:border-zinc-800 hover:bg-zinc-900"
              >
                <img
                  src={logoUrl}
                  alt="AntFlow"
                  className="h-6 w-6 object-contain transition-opacity duration-[120ms] group-hover:opacity-0 group-focus-visible:opacity-0"
                />
                <PanelLeft className="absolute h-4 w-4 text-zinc-200 opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-visible:opacity-100" />
              </button>
            )}
            <span className="hidden truncate text-zinc-500 sm:inline">{organization.name}</span>
            <span className="hidden text-zinc-700 sm:inline">/</span>
            <span className="truncate font-medium text-zinc-100">{ROUTE_TITLES[route]}</span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="hidden h-8 items-center gap-2 rounded-md border border-zinc-800 bg-[#111114] px-2.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 sm:inline-flex"
            >
              <Search className="h-3.5 w-3.5 text-zinc-500" />
              <span>Jump to…</span>
              <kbd className="ml-2 rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 font-mono text-[0.6875rem] text-zinc-500">
                ⌘K
              </kbd>
            </button>
            <NotificationBell placement="bottom-right" />
          </div>
        </header>

        <main
          key={isOffice ? 'view-office' : 'view-page'}
          className={
            isOffice
              ? 'workspace-mode-enter relative z-0 h-[calc(100dvh-3.25rem)] min-h-0 flex-1 overflow-hidden'
              : 'workspace-mode-enter mx-auto w-full max-w-[1440px] flex-1 px-6 py-7 lg:px-10'
          }
        >
          {children}
        </main>
      </div>

      <CommandPalette />
      <Toast />
    </div>
  );
}
