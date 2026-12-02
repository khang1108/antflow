import type { HumanPrincipal, Organization } from '@/domain/entities/audit';
import { cn } from '@/shared/lib/cn';
import { NotificationBell } from '@/shared/ui/NotificationBell';
import { UserMenu } from '@/shared/ui/UserMenu';
import { type AppRoute } from '@/store/useAppStore';
import {
  Pin,
  PinOff
} from 'lucide-react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { type FocusEvent } from 'react';
import logoUrl from "../../assets/Logo.png";
import { DesktopNavigationLinks } from "./DesktopNavigationLinks";

interface DesktopNavigationDockProps {
  dockRef: RefObject<HTMLElement | null>;
  dockPinned: boolean;
  handleDockPointerEnter: () => void;
  handleDockPointerLeave: () => void;
  handleDockFocusCapture: (event: FocusEvent<HTMLElement>) => void;
  handleDockBlurCapture: (event: FocusEvent<HTMLElement>) => void;
  handleNavigate: (nextRoute: AppRoute) => void;
  organization: Organization;
  setDockPinned: Dispatch<SetStateAction<boolean>>;
  route: AppRoute;
  pendingApprovalsCount: number;
  principal: HumanPrincipal;
  signOut: () => Promise<void>;
}

export function DesktopNavigationDock({
  dockRef,
  dockPinned,
  handleDockPointerEnter,
  handleDockPointerLeave,
  handleDockFocusCapture,
  handleDockBlurCapture,
  handleNavigate,
  organization,
  setDockPinned,
  route,
  pendingApprovalsCount,
  principal,
  signOut,
}: DesktopNavigationDockProps) {
  return (
    <aside
      ref={dockRef}
      data-expanded={dockPinned ? 'true' : 'false'}
      aria-label="Primary navigation"
      onPointerEnter={handleDockPointerEnter}
      onPointerLeave={handleDockPointerLeave}
      onFocusCapture={handleDockFocusCapture}
      onBlurCapture={handleDockBlurCapture}
      className="af-dock-root pointer-events-none fixed top-3 bottom-3 left-3 z-40 hidden w-[236px] md:block"
    >
      <div className="af-dock-sensor" aria-hidden="true" />
      <div className="af-dock-shadow" aria-hidden="true" />

      <div className="af-dock-clip">
        <div className="af-dock-cap" aria-hidden="true" />

        <div className="relative z-10 flex h-full w-full flex-col justify-between py-3.5 pr-3 pl-[14px]">
          {/* Top Brand Emblem */}
          <div className="flex shrink-0 items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleNavigate('overview')}
              title="AntFlow Overview"
              aria-label="AntFlow Overview"
              className="af-rail-row flex min-w-0 items-center gap-2.5 text-left"
            >
              <span className="af-rail-icon-hit grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#2b2b34] bg-[#191921] shadow-inner">
                <img src={logoUrl} alt="AntFlow" className="h-6 w-6 object-contain" />
              </span>
              <span className="af-rail-reveal min-w-0">
                <strong className="block truncate text-[0.875rem] font-semibold tracking-tight text-zinc-100">
                  AntFlow
                </strong>
                <small className="block truncate text-[0.6875rem] text-zinc-400">
                  {organization.name}
                </small>
              </span>
            </button>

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
                'af-rail-reveal grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors',
                dockPinned
                  ? 'border-zinc-500/70 bg-[#23232c] text-zinc-100 hover:border-zinc-400'
                  : 'border-[var(--border-input)] bg-[#18181f] text-zinc-400 hover:border-zinc-600 hover:text-zinc-100',
              )}
            >
              {dockPinned ? (
                <PinOff className="h-3.5 w-3.5" />
              ) : (
                <Pin className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Middle Primary Nav Stack */}
          <DesktopNavigationLinks
            route={route}
            pendingApprovalsCount={pendingApprovalsCount}
            handleNavigate={handleNavigate}
          />

          {/* Bottom Utility Labels (aligned 1:1 with unclipped popover triggers outside clip-path) */}
          <div className="flex w-full shrink-0 flex-col gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
            <div className="flex h-10 items-center gap-2.5">
              <span className="h-10 w-10 shrink-0" aria-hidden="true" />
              <span className="af-rail-reveal truncate text-xs font-medium text-zinc-300">
                Notifications
              </span>
            </div>

            <div className="flex h-10 items-center gap-2.5">
              <span className="h-10 w-10 shrink-0" aria-hidden="true" />
              <div className="af-rail-reveal min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-zinc-100">
                  {principal.displayName}
                </div>
                <div className="truncate text-[0.6875rem] text-zinc-400">
                  {organization.name}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Unclipped Popover Triggers (Notifications + Account) positioned over the left 40px track */}
      <div className="pointer-events-none absolute bottom-[15px] left-[15px] z-20 flex w-10 flex-col gap-2">
        <div className="pointer-events-auto">
          <NotificationBell variant="rail" placement="right-end" />
        </div>
        <div className="pointer-events-auto">
          <UserMenu
            displayName={principal.displayName}
            email={principal.email}
            initials={principal.initials}
            orgName={organization.name}
            placement="right-end"
            variant="rail"
            onOpenSettings={() => handleNavigate('settings')}
            onSignOut={() => void signOut()}
          />
        </div>
      </div>
    </aside>
  );
}
