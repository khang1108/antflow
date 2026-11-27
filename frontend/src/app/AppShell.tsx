import { createElement, useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import {
  Menu,
  PanelLeft,
  Pin,
  PinOff,
  Search,
  Settings as SettingsIcon,
  ShieldAlert,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import logoUrl from '../assets/Logo.png';
import { useWorkforceStore, type AppRoute } from '@/store/useWorkforceStore';
import { approvalsApi } from '@/shared/api/policiesApi';
import { shieldApi } from '@/shared/api/shieldApi';
import { useShortcut } from '@/shared/shortcuts';
import { CommandPalette } from '@/shared/ui/CommandPalette';
import { NotificationBell } from '@/shared/ui/NotificationBell';
import { Toast } from '@/shared/ui/Toast';
import { UserMenu } from '@/shared/ui/UserMenu';
import { cn } from '@/shared/lib/cn';
import { NAV_ITEMS, ROUTE_TITLES } from './navigation';

const DOCK_PINNED_STORAGE_KEY = 'antflow-dock-pinned-v2';
const DOCK_HOVER_LEAVE_DELAY_MS = 100;
const APPROVALS_POLL_INTERVAL_MS = 30_000;

function readInitialDockPinned(): boolean {
  try {
    return localStorage.getItem(DOCK_PINNED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getRouteIcon(route: AppRoute): LucideIcon {
  const matched = NAV_ITEMS.find((item) => item.id === route);
  if (matched) return matched.icon;
  if (route === 'incident-command') return ShieldAlert;
  if (route === 'profile') return Users;
  return SettingsIcon;
}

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
  const [dockPinned, setDockPinned] = useState<boolean>(readInitialDockPinned);
  const [dockHovered, setDockHovered] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const dockLeaveTimerRef = useRef<number | null>(null);
  const dockPointerInsideRef = useRef(false);
  const isDockExpanded = dockPinned || dockHovered;

  const clearDockLeaveTimer = () => {
    if (dockLeaveTimerRef.current !== null) {
      window.clearTimeout(dockLeaveTimerRef.current);
      dockLeaveTimerRef.current = null;
    }
  };

  useEffect(() => clearDockLeaveTimer, []);

  useEffect(() => {
    try {
      localStorage.setItem(DOCK_PINNED_STORAGE_KEY, String(dockPinned));
    } catch {
      // Ignore storage errors
    }
  }, [dockPinned]);

  useShortcut({
    id: 'sidebar.toggle',
    keys: 'Mod+B',
    label: 'Toggle Navigation Dock',
    description: 'Pin or unpin the floating navigation dock',
    category: 'Navigation',
    scope: 'global',
    handler: () => setDockPinned((prev) => !prev),
  });

  const scheduleDockCollapse = () => {
    clearDockLeaveTimer();
    dockLeaveTimerRef.current = window.setTimeout(() => {
      if (!dockPointerInsideRef.current) {
        setDockHovered(false);
      }
      dockLeaveTimerRef.current = null;
    }, DOCK_HOVER_LEAVE_DELAY_MS);
  };

  const handleDockPointerEnter = () => {
    dockPointerInsideRef.current = true;
    clearDockLeaveTimer();
    setDockHovered(true);
  };

  const handleDockPointerLeave = () => {
    dockPointerInsideRef.current = false;
    scheduleDockCollapse();
  };

  const handleDockFocusCapture = () => {
    clearDockLeaveTimer();
    setDockHovered(true);
  };

  const handleDockBlurCapture = (event: FocusEvent<HTMLElement>) => {
    const nextFocused = event.relatedTarget as Node | null;
    if (event.currentTarget.contains(nextFocused)) return;
    if (!dockPointerInsideRef.current) {
      scheduleDockCollapse();
    }
  };

  const handleNavigate = (nextRoute: AppRoute) => {
    setRoute(nextRoute);
    setMobileMenuOpen(false);
  };

  return (
    <div
      className={cn(
        'af-spatial-canvas flex w-full text-zinc-100',
        isOffice ? 'h-dvh overflow-hidden' : 'min-h-dvh',
      )}
    >
      {/* Desktop spacer reserves only the pinned dock footprint so hover overlays never reflow <main> / WebGL */}
      <div
        aria-hidden="true"
        className={cn(
          'my-3 ml-3 hidden shrink-0 transition-[width] duration-200 ease-[var(--ease-drawer)] md:block',
          dockPinned ? 'w-[236px]' : 'w-[68px]',
        )}
      />

      {/* Desktop Floating Capsule Rail Dock */}
      <aside
        aria-label="Primary navigation"
        onPointerEnter={handleDockPointerEnter}
        onPointerLeave={handleDockPointerLeave}
        onFocusCapture={handleDockFocusCapture}
        onBlurCapture={handleDockBlurCapture}
        className={cn(
          'fixed top-3 bottom-3 left-3 z-40 hidden flex-col justify-between rounded-[28px] border border-[#26262e] bg-[#111116]/95 py-3.5 shadow-[0_18px_42px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl transition-[width,padding] duration-200 ease-[var(--ease-drawer)] after:absolute after:inset-y-0 after:-right-4 after:w-4 after:content-[\'\'] md:flex',
          isDockExpanded ? 'w-[236px] px-3' : 'w-[68px] items-center px-2',
        )}
      >
        {/* Top Brand Emblem */}
        <div
          className={cn(
            'flex shrink-0 items-center overflow-hidden',
            isDockExpanded ? 'justify-between gap-2 px-1' : 'justify-center',
          )}
        >
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            title="AntFlow Overview"
            aria-label="AntFlow Overview"
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#2b2b34] bg-[#191921] shadow-inner">
              <img src={logoUrl} alt="AntFlow" className="h-6 w-6 object-contain" />
            </span>
            {isDockExpanded && (
              <span className="min-w-0">
                <strong className="block truncate text-[0.875rem] font-semibold tracking-tight text-zinc-100">
                  AntFlow
                </strong>
                <small className="block truncate text-[0.6875rem] text-zinc-500">
                  {organization.name}
                </small>
              </span>
            )}
          </button>

          {isDockExpanded && (
            <button
              type="button"
              onClick={() => setDockPinned((prev) => !prev)}
              aria-pressed={dockPinned}
              title={
                dockPinned
                  ? 'Unpin dock (auto-collapse on hover leave)'
                  : 'Pin dock open (Ctrl/⌘ B)'
              }
              aria-label={dockPinned ? 'Unpin navigation dock' : 'Pin navigation dock open'}
              className={cn(
                'grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors',
                dockPinned
                  ? 'border-zinc-500/70 bg-[#23232c] text-zinc-100 hover:border-zinc-400'
                  : 'border-[#282830] bg-[#18181f] text-zinc-400 hover:border-zinc-600 hover:text-zinc-100',
              )}
            >
              {dockPinned ? (
                <PinOff className="h-3.5 w-3.5" />
              ) : (
                <Pin className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        {/* Middle Primary Nav Stack */}
        <nav
          className={cn(
            'my-2 flex flex-1 flex-col justify-center gap-1.5',
            isDockExpanded ? 'w-full overflow-x-hidden overflow-y-auto' : 'items-center',
          )}
        >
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
                onClick={() => handleNavigate(item.id)}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                title={isDockExpanded ? undefined : item.label}
                className={cn(
                  'group relative flex shrink-0 items-center transition-[background-color,color,box-shadow,transform] duration-[150ms] ease-[var(--ease-out)] active:scale-[0.96]',
                  isDockExpanded
                    ? 'h-9.5 w-full gap-2.5 rounded-full px-3 text-left text-xs font-medium'
                    : 'h-10 w-10 justify-center rounded-full',
                  active
                    ? 'bg-zinc-100 text-zinc-950 shadow-[0_4px_14px_rgba(244,244,245,0.22)]'
                    : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100',
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {isDockExpanded && <span className="flex-1 truncate">{item.label}</span>}

                {badge !== null &&
                  (isDockExpanded ? (
                    <span
                      className={cn(
                        'min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[0.6875rem] font-semibold tabular-nums',
                        item.id === 'approvals' && pendingApprovalsCount > 0
                          ? 'bg-amber-400/20 text-amber-300'
                          : active
                            ? 'bg-zinc-900/15 text-zinc-900'
                            : 'bg-[#23232c] text-zinc-300',
                      )}
                    >
                      {badge}
                    </span>
                  ) : (
                    item.id === 'approvals' &&
                    pendingApprovalsCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[0.625rem] font-bold text-zinc-950 tabular-nums ring-2 ring-[#111116]">
                        {pendingApprovalsCount > 9 ? '9+' : pendingApprovalsCount}
                      </span>
                    )
                  ))}

                {!isDockExpanded && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-[calc(100%+12px)] z-50 rounded-full border border-[#2c2c36] bg-[#16161d] px-3 py-1 text-[0.72rem] font-medium whitespace-nowrap text-zinc-100 opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                  >
                    {item.label}
                    {badge !== null ? ` · ${badge}` : ''}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Utility Stack (Notifications, Settings, Account) */}
        <div
          className={cn(
            'flex shrink-0 flex-col gap-2 border-t border-dashed border-[#26262f] pt-3',
            isDockExpanded ? 'w-full' : 'items-center',
          )}
        >
          <div className={cn('flex items-center gap-2', isDockExpanded ? 'justify-between px-0.5' : 'flex-col')}>
            <NotificationBell
              variant={isDockExpanded ? 'topbar' : 'rail'}
              placement={isDockExpanded ? 'top-left' : 'right-end'}
            />

            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              aria-label="Settings"
              aria-current={route === 'settings' ? 'page' : undefined}
              title={isDockExpanded ? undefined : 'Settings'}
              className={cn(
                'grid shrink-0 place-items-center overflow-hidden rounded-full border transition-colors',
                isDockExpanded ? 'h-9 flex-1 grid-flow-col gap-2 px-3 text-xs font-medium' : 'h-10 w-10',
                route === 'settings'
                  ? 'border-zinc-200 bg-zinc-100 text-zinc-950 shadow-[0_4px_14px_rgba(244,244,245,0.2)]'
                  : 'border-[#282830] bg-[#18181f] text-zinc-400 hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-100',
              )}
            >
              <SettingsIcon className="h-4 w-4 shrink-0" />
              {isDockExpanded && <span className="truncate">Settings</span>}
            </button>
          </div>

          <UserMenu
            displayName={principal.displayName}
            email={principal.email}
            initials={principal.initials}
            orgName={organization.name}
            placement={isDockExpanded ? 'top-left' : 'right-end'}
            variant={isDockExpanded ? 'sidebar-card' : 'rail'}
            onOpenSettings={() => handleNavigate('settings')}
            onSignOut={() => void signOut()}
          />
        </div>
      </aside>

      {/* Mobile Floating Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 p-3 backdrop-blur-sm md:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="flex h-full w-72 max-w-[calc(100vw-1.5rem)] flex-col justify-between rounded-[26px] border border-[#282830] bg-[#121217] p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-dashed border-[#26262f] pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#2b2b34] bg-[#191921]">
                  <img src={logoUrl} alt="AntFlow" className="h-5 w-5 object-contain" />
                </span>
                <div className="min-w-0">
                  <strong className="block truncate text-sm font-semibold text-zinc-100">AntFlow</strong>
                  <small className="block truncate text-[0.7rem] text-zinc-500">{organization.name}</small>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-full border border-[#282830] bg-[#18181f] text-zinc-400 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="my-3 flex-1 space-y-1 overflow-y-auto">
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
                    onClick={() => handleNavigate(item.id)}
                    className={cn(
                      'flex h-10 w-full items-center gap-3 rounded-full px-3.5 text-left text-xs font-medium transition-colors',
                      active
                        ? 'bg-zinc-100 text-zinc-950 font-semibold'
                        : 'text-zinc-300 hover:bg-[#1d1d25] hover:text-zinc-100',
                    )}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {badge !== null && (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[0.6875rem] tabular-nums',
                          active ? 'bg-zinc-900/15 text-zinc-900' : 'bg-[#23232c] text-zinc-300',
                        )}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => handleNavigate('settings')}
                className={cn(
                  'flex h-10 w-full items-center gap-3 rounded-full px-3.5 text-left text-xs font-medium transition-colors',
                  route === 'settings'
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-300 hover:bg-[#1d1d25] hover:text-zinc-100',
                )}
              >
                <SettingsIcon className="h-4 w-4 shrink-0" />
                <span>Settings</span>
              </button>
            </nav>

            <div className="border-t border-dashed border-[#26262f] pt-3">
              <UserMenu
                displayName={principal.displayName}
                email={principal.email}
                initials={principal.initials}
                orgName={organization.name}
                placement="top-left"
                variant="sidebar-card"
                onOpenSettings={() => handleNavigate('settings')}
                onSignOut={() => void signOut()}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Spatial Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Top Floating Context Pill Bar */}
        <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-3 px-4 pt-3 pb-2 lg:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#26262e] bg-[#121217]/95 text-zinc-200 shadow-lg md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="inline-flex h-10 max-w-full items-center gap-2.5 rounded-full border border-[#26262e] bg-[#121217]/92 px-4 shadow-[0_10px_26px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-md">
              {createElement(getRouteIcon(route), { className: 'h-4 w-4 shrink-0 text-zinc-300' })}
              <span className="truncate text-xs font-semibold text-zinc-100">
                {ROUTE_TITLES[route]}
              </span>
              <span className="hidden text-zinc-600 sm:inline">·</span>
              <span className="hidden truncate text-[0.72rem] text-zinc-400 sm:inline">
                {organization.name}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!dockPinned && (
              <button
                type="button"
                onClick={() => setDockPinned(true)}
                title="Pin navigation dock open (Ctrl/⌘ B)"
                aria-label="Pin navigation dock open"
                className="hidden h-9 w-9 place-items-center rounded-full border border-[#26262e] bg-[#121217]/92 text-zinc-400 shadow-lg backdrop-blur-md transition-colors hover:border-zinc-600 hover:text-zinc-100 md:grid"
              >
                <PanelLeft className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Open command palette"
              className="inline-flex h-9 items-center gap-2 rounded-full border border-[#26262e] bg-[#121217]/92 px-3.5 text-xs text-zinc-400 shadow-[0_10px_26px_rgba(0,0,0,0.42)] backdrop-blur-md transition-colors hover:border-zinc-600 hover:text-zinc-100"
            >
              <Search className="h-3.5 w-3.5 text-zinc-400" />
              <span className="hidden sm:inline">Jump to…</span>
              <kbd className="hidden rounded-full border border-[#2b2b34] bg-[#1a1a22] px-1.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400 sm:inline">
                ⌘K
              </kbd>
            </button>

            <div className="md:hidden">
              <NotificationBell placement="bottom-right" variant="topbar" />
            </div>
          </div>
        </header>

        <main
          key={isOffice ? 'view-office' : 'view-page'}
          className={
            isOffice
              ? 'workspace-mode-enter relative z-0 mx-3 mb-3 h-[calc(100dvh-4.75rem)] min-h-0 flex-1 overflow-hidden rounded-[24px] border border-[#26262e] shadow-2xl'
              : 'workspace-mode-enter mx-auto w-full max-w-[1520px] flex-1 px-4 pt-2 pb-7 lg:px-6'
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
