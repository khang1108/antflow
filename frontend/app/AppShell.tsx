import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  Hammer,
  PanelLeft,
  Play,
  Plus,
} from 'lucide-react';
import logoUrl from '../assets/Logo.png';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { useShortcut } from '@/shared/shortcuts';
import { Avatar } from '@/shared/ui/Avatar';
import { CommandPalette } from '@/shared/ui/CommandPalette';
import { NotificationBell } from '@/shared/ui/NotificationBell';
import { Toast } from '@/shared/ui/Toast';
import { UserMenu } from '@/shared/ui/UserMenu';
import { cn } from '@/shared/lib/cn';
import { NAV_ITEMS, ROUTE_TITLES } from './navigation';

const SIDEBAR_WIDTH_STORAGE_KEY = 'antflow-sidebar-width-v1';
const DEFAULT_SIDEBAR_WIDTH = 250;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 380;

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
  onOpenNewTeam: () => void;
}

export function AppShell({ children, onOpenNewTeam }: AppShellProps) {
  const route = useWorkforceStore((s) => s.route);
  const organization = useWorkforceStore((s) => s.organization);
  const principal = useWorkforceStore((s) => s.principal);
  const workers = useWorkforceStore((s) => s.workers);
  const teams = useWorkforceStore((s) => s.teams);
  const approvals = useWorkforceStore((s) => s.approvals);
  const findingApprovals = useWorkforceStore((s) => s.security.findingApprovals);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const showToast = useWorkforceStore((s) => s.showToast);
  const signOut = useWorkforceStore((s) => s.signOut);
  const syncBackendWorkers = useWorkforceStore((s) => s.syncBackendWorkers);

  useEffect(() => {
    // Offline/preview mode keeps the local roster; the next mount retries.
    void syncBackendWorkers().catch(() => undefined);
  }, [organization.id, syncBackendWorkers]);

  const pendingApprovalsCount =
    approvals.filter((a) => a.state === 'pending').length +
    findingApprovals.filter((a) => a.status === 'pending').length;
  const isCanvas = route === 'canvas';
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

  const modeSwitcher = (
    <div
      role="tablist"
      aria-label="Workspace mode"
      className="relative grid grid-cols-2 rounded-lg border border-white/[0.08] bg-[#121318] p-0.5"
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-[#242731] shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] transition-transform duration-[180ms] ease-[var(--ease-out)] motion-reduce:transition-none',
          isCanvas ? 'translate-x-0' : 'translate-x-full',
        )}
      />
      <button
        type="button"
        role="tab"
        aria-selected={isCanvas}
        onClick={() => setRoute('canvas')}
        className={cn(
          'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-[120ms]',
          isCanvas ? 'text-white' : 'text-[#8898b3] hover:text-[#e2e8f0]',
        )}
      >
        <Hammer className="h-3.5 w-3.5" />
        Build
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={!isCanvas}
        onClick={() => setRoute('sessions')}
        className={cn(
          'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-[120ms]',
          !isCanvas ? 'text-white' : 'text-[#8898b3] hover:text-[#e2e8f0]',
        )}
      >
        <Play className="h-3.5 w-3.5" />
        Run
      </button>
    </div>
  );

  return (
    <div
      style={
        {
          '--sidebar-w': `${sidebarCollapsed ? 0 : sidebarWidth}px`,
        } as CSSProperties
      }
      className={cn(
        'grid grid-cols-[var(--sidebar-w)_minmax(0,1fr)] motion-reduce:transition-none',
        isCanvas ? 'h-dvh overflow-hidden' : 'min-h-dvh',
        isResizing
          ? 'select-none transition-none'
          : 'transition-[grid-template-columns] duration-[220ms] ease-[var(--ease-drawer)]',
      )}
    >
      <aside
        aria-hidden={sidebarCollapsed}
        className={cn(
          'sticky top-0 z-20 flex h-dvh flex-col border-r border-[#1c2a42] bg-[#0c1424] pt-5 pb-3.5 transition-opacity duration-[150ms] ease-[var(--ease-out)] motion-reduce:transition-none',
          sidebarCollapsed
            ? 'pointer-events-none overflow-hidden border-r-0 px-0 opacity-0'
            : 'px-3 opacity-100',
        )}
      >
          <div className="mx-2 mb-5 flex shrink-0 items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <img
                src={logoUrl}
                alt="AntFlow logo"
                className="h-9 w-9 object-contain"
              />
              <div>
                <strong className="block text-[15px] tracking-tight text-[#edf3ff]">
                  Ant<span className="text-[#a4b5ce]">Flow</span>
                </strong>
                <small className="mt-0.5 block text-[9px] font-bold tracking-[1.6px] text-[#7889a6]">
                  DIGITAL WORKFORCE
                </small>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Close sidebar (Ctrl/⌘ B)"
              aria-label="Close sidebar"
              className="grid h-8 w-8 place-items-center rounded-lg text-[#8898b3] transition-colors hover:bg-[#17243a] hover:text-[#edf3ff]"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          </div>

        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="mb-2 px-3 text-[10px] font-bold tracking-[1.1px] text-[#70819b]">
            WORKSPACE
          </div>

          <nav className="grid gap-0.5">
            {NAV_ITEMS.map((item) => {
              const active =
                route === item.id || (item.id === 'workforce' && route === 'profile');
              const badge =
                item.id === 'workforce'
                  ? workers.length
                  : item.id === 'approvals'
                    ? pendingApprovalsCount
                    : null;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={cn(
                    'flex min-h-[38px] w-full items-center gap-3 rounded-[9px] border border-transparent px-3 py-2 text-left text-xs font-medium text-[#9caec8] transition-colors hover:bg-[#17243a] hover:text-white',
                    active && 'border-[#a28cff] bg-[#a28cff] font-semibold text-[#141329] hover:bg-[#a28cff] hover:text-[#141329]',
                  )}
                >
                  <item.icon
                    className={cn(
                      'h-4 w-4 flex-none text-[#92a3bd]',
                      active && 'text-[#141329]',
                    )}
                  />
                  <span className="flex-1 truncate">{item.label}</span>
                  {badge !== null && (
                    <span
                      className={cn(
                        'min-w-[20px] rounded-md bg-[#24324a] px-1.5 py-0.5 text-center text-[10px] text-[#aebbd2]',
                        active && 'bg-[#141329]/15 text-[#141329]',
                      )}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="mt-7 mb-2 flex items-center justify-between px-3 text-[10px] font-bold tracking-[1.1px] text-[#70819b]">
            <span>YOUR TEAMS</span>
            <button
              type="button"
              onClick={onOpenNewTeam}
              title="Create team"
              aria-label="Create team"
              className="rounded p-0.5 text-[#aebdd4] hover:bg-[#17243a] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid gap-0.5">
            {teams.length > 0 ? (
              teams.map((team) => (
                <button
                  key={team.id}
                  type="button"
                  onClick={() => {
                    setRoute('workforce');
                    showToast(
                      `${team.name}: ${team.workerIds.length} worker(s) · ${team.mission}`,
                    );
                  }}
                  className="flex min-h-[36px] w-full items-center gap-2 rounded-[9px] px-3 py-1.5 text-left text-xs text-[#9caec8] hover:bg-[#17243a] hover:text-white"
                >
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#9c82ff]" />
                  <span className="min-w-0 flex-1 truncate font-medium text-[#dce5f5]">
                    {team.name}
                  </span>
                  <span className="rounded bg-[#1a2840] px-1.5 py-0.5 text-[10px] text-[#9fb2cc]">
                    {team.workerIds.length}
                  </span>
                </button>
              ))
            ) : (
              <button
                type="button"
                onClick={onOpenNewTeam}
                className="px-3 py-1.5 text-left text-[11px] text-[#6d7f9c] hover:text-[#aebdd4]"
              >
                No teams yet · click + to create
              </button>
            )}
          </div>

          <div className="mt-5 mb-2 flex items-center justify-between px-3 text-[10px] font-bold tracking-[1.1px] text-[#70819b]">
            <span>DIGITAL WORKERS</span>
          </div>

          <div className="grid gap-0.5">
            {workers.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => selectWorker(w.id)}
                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-[9px] px-3 py-1.5 text-left text-xs text-[#9caec8] hover:bg-[#17243a] hover:text-white"
              >
                <Avatar
                  initials={w.initials}
                  src={w.avatarUrl}
                  color={w.accentColor}
                  size="xs"
                />
                <span className="min-w-0 flex-1 truncate">
                  {w.name} <span className="text-[#72849f]">· {w.department}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="shrink-0">
          <NotificationBell />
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
                  ? 'w-[2px] bg-[#f97316]'
                  : 'bg-transparent group-hover:w-[2px] group-hover:bg-[#3c5073]',
              )}
            />
          </div>
        )}
      </aside>

      <div className="flex min-h-0 min-w-0 flex-col">
        <header className="grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-[#1c2a42] px-4 sm:h-16 sm:gap-4 sm:px-6 lg:px-9">
          <div className="flex min-w-0 items-center gap-2.5 text-xs text-[#aebbd1]">
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Open sidebar (Ctrl/⌘ B)"
                aria-label="Open sidebar"
                className="group relative mr-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-transparent transition-colors hover:border-[#26344c] hover:bg-[#142037]"
              >
                <img
                  src={logoUrl}
                  alt="AntFlow"
                  className="h-8 w-8 object-contain transition-opacity duration-[120ms] group-hover:opacity-0 group-focus-visible:opacity-0"
                />
                <PanelLeft className="absolute h-[18px] w-[18px] text-[#edf3ff] opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-visible:opacity-100" />
              </button>
            )}
            <span className="hidden truncate sm:inline">{organization.name}</span>
            <span className="hidden text-[#556781] sm:inline">/</span>
            <b className="truncate font-semibold text-[#e9effb]">{ROUTE_TITLES[route]}</b>
          </div>

          <div className="flex justify-center">{modeSwitcher}</div>
          <div />
        </header>

        <main
          key={isCanvas ? 'mode-build' : 'mode-run'}
          className={
            isCanvas
              ? 'workspace-mode-enter relative z-0 h-[calc(100dvh-3.5rem)] min-h-0 flex-1 overflow-hidden sm:h-[calc(100dvh-4rem)]'
              : 'workspace-mode-enter mx-auto w-full max-w-[1560px] flex-1 px-4 pt-6 pb-14 sm:px-6 sm:pt-8 sm:pb-16 lg:px-9'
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
