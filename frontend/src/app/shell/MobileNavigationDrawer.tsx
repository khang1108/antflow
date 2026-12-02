import type { HumanPrincipal, Organization } from '@/domain/entities/audit';
import { cn } from '@/shared/lib/cn';
import { UserMenu } from '@/shared/ui/UserMenu';
import { type AppRoute } from '@/store/useAppStore';
import {
  X
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import logoUrl from "../../assets/Logo.png";
import { NAV_ITEMS } from "../navigation";

interface MobileNavigationDrawerProps {
  setMobileMenuOpen: Dispatch<SetStateAction<boolean>>;
  organization: Organization;
  route: AppRoute;
  pendingApprovalsCount: number;
  handleNavigate: (nextRoute: AppRoute) => void;
  principal: HumanPrincipal;
  signOut: () => Promise<void>;
}

export function MobileNavigationDrawer({
  setMobileMenuOpen,
  organization,
  route,
  pendingApprovalsCount,
  handleNavigate,
  principal,
  signOut,
}: MobileNavigationDrawerProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 p-3 backdrop-blur-sm md:hidden"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setMobileMenuOpen(false);
      }}
    >
      <div className="flex h-full w-72 max-w-[calc(100vw-1.5rem)] flex-col justify-between rounded-[26px] border border-[var(--border-input)] bg-[#121217] p-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#2b2b34] bg-[#191921]">
              <img src={logoUrl} alt="AntFlow" className="h-5 w-5 object-contain" />
            </span>
            <div className="min-w-0">
              <strong className="block truncate text-sm font-semibold text-zinc-100">AntFlow</strong>
              <small className="block truncate text-[0.7rem] text-zinc-400">{organization.name}</small>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="grid h-8 w-8 place-items-center rounded-full border border-[var(--border-input)] bg-[#18181f] text-zinc-400 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="my-3 flex-1 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const active =
              route === item.id ||
              (item.id === 'repositories' && route === 'repository-detail') ||
              (item.id === 'incidents' && route === 'incident-command');
            const badge =
              item.id === 'approvals' && pendingApprovalsCount > 0
                ? pendingApprovalsCount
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

        </nav>

        <div className="border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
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
  );
}
