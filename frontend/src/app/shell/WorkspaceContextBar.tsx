import type { Organization } from '@/domain/entities/audit';
import { NotificationBell } from '@/shared/ui/NotificationBell';
import { type AppRoute } from '@/store/useAppStore';
import {
  Menu,
  PanelLeft,
  Search,
  type LucideIcon
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { createElement } from 'react';
import { ROUTE_TITLES } from "../navigation";

interface WorkspaceContextBarProps {
  setMobileMenuOpen: Dispatch<SetStateAction<boolean>>;
  getRouteIcon: (route: AppRoute) => LucideIcon;
  route: AppRoute;
  organization: Organization;
  dockPinned: boolean;
  setDockPinned: Dispatch<SetStateAction<boolean>>;
  setCommandPaletteOpen: (open: boolean) => void;
}

export function WorkspaceContextBar({
  setMobileMenuOpen,
  getRouteIcon,
  route,
  organization,
  dockPinned,
  setDockPinned,
  setCommandPaletteOpen,
}: WorkspaceContextBarProps) {
  return (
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
          <span className="hidden text-zinc-400 sm:inline">·</span>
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
  );
}
