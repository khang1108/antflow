import { cn } from '@/shared/lib/cn';
import { CommandPalette } from '@/shared/ui/CommandPalette';
import { Toast } from '@/shared/ui/Toast';
import { useAppStore } from '@/store/useAppStore';
import { type ReactNode } from 'react';
import { DesktopNavigationDock } from "./shell/DesktopNavigationDock";
import { MobileNavigationDrawer } from "./shell/MobileNavigationDrawer";
import { getRouteIcon } from "./shell/shellHelpers";
import { useNavigationDock } from "./shell/useNavigationDock";
import { usePendingApprovals } from "./shell/usePendingApprovals";
import { WorkspaceContextBar } from "./shell/WorkspaceContextBar";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const route = useAppStore((s) => s.route);
  const organization = useAppStore((s) => s.organization);
  const principal = useAppStore((s) => s.principal);
  const setRoute = useAppStore((s) => s.setRoute);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const signOut = useAppStore((s) => s.signOut);

  const { pendingApprovalsCount } = usePendingApprovals(route, organization);

  const isOffice = route === 'office';
  const {
    dockPinned,
    dockRef,
    handleDockPointerEnter,
    handleDockPointerLeave,
    handleDockFocusCapture,
    handleDockBlurCapture,
    handleNavigate,
    setDockPinned,
    mobileMenuOpen,
    setMobileMenuOpen,
  } = useNavigationDock(setRoute);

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

      {/* Desktop Floating Capsule Rail Dock (GPU clip-path + non-blocking sensor via data-expanded) */}
      <DesktopNavigationDock
        dockRef={dockRef}
        dockPinned={dockPinned}
        handleDockPointerEnter={handleDockPointerEnter}
        handleDockPointerLeave={handleDockPointerLeave}
        handleDockFocusCapture={handleDockFocusCapture}
        handleDockBlurCapture={handleDockBlurCapture}
        handleNavigate={handleNavigate}
        organization={organization}
        setDockPinned={setDockPinned}
        route={route}
        pendingApprovalsCount={pendingApprovalsCount}
        principal={principal}
        signOut={signOut}
      />

      {/* Mobile Floating Navigation Drawer */}
      {mobileMenuOpen && (
        <MobileNavigationDrawer
          setMobileMenuOpen={setMobileMenuOpen}
          organization={organization}
          route={route}
          pendingApprovalsCount={pendingApprovalsCount}
          handleNavigate={handleNavigate}
          principal={principal}
          signOut={signOut}
        />
      )}

      {/* Main Spatial Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Top Floating Context Pill Bar */}
        <WorkspaceContextBar
          setMobileMenuOpen={setMobileMenuOpen}
          getRouteIcon={getRouteIcon}
          route={route}
          organization={organization}
          dockPinned={dockPinned}
          setDockPinned={setDockPinned}
          setCommandPaletteOpen={setCommandPaletteOpen}
        />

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
