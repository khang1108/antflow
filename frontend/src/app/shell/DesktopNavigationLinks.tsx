import { cn } from '@/shared/lib/cn';
import { type AppRoute } from '@/store/useAppStore';
import { NAV_ITEMS } from "../navigation";

interface DesktopNavigationLinksProps {
  route: AppRoute;
  pendingApprovalsCount: number;
  handleNavigate: (nextRoute: AppRoute) => void;
}

export function DesktopNavigationLinks({ route, pendingApprovalsCount, handleNavigate }: DesktopNavigationLinksProps) {
  return (
    <nav className="my-2 flex w-full flex-1 flex-col justify-center gap-1.5 overflow-x-hidden overflow-y-auto">
      {NAV_ITEMS.map((item, idx) => {
        const prevGroup = idx > 0 ? (NAV_ITEMS[idx - 1]?.group ?? item.group) : item.group;
        const showDivider = idx > 0 && item.group !== prevGroup;
        const active =
          route === item.id ||
          (item.id === 'repositories' && route === 'repository-detail') ||
          (item.id === 'incidents' && route === 'incident-command');
        const badge =
          item.id === 'approvals' && pendingApprovalsCount > 0
            ? pendingApprovalsCount
            : null;

        return (
          <div key={item.id} className="w-full">
            {showDivider && (
              <div className="my-1.5 mx-2 h-px bg-[var(--border-subtle)]" aria-hidden="true" />
            )}
            <button
              type="button"
              onClick={() => handleNavigate(item.id)}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              title={item.label}
              className="af-rail-row group relative flex h-10 w-full shrink-0 items-center gap-2.5 rounded-full text-left text-xs font-medium active:scale-[0.98]"
            >
              <span
                className={cn(
                  'af-rail-icon-hit relative grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors duration-150',
                  active
                    ? 'bg-zinc-100 text-zinc-950 shadow-[0_4px_14px_rgba(244,244,245,0.22)]'
                    : 'text-zinc-400 group-hover:bg-[#1e1e26] group-hover:text-zinc-100',
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.id === 'approvals' && pendingApprovalsCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[0.625rem] font-bold text-zinc-950 tabular-nums ring-2 ring-[#121217] md:group-hover:hidden">
                    {pendingApprovalsCount > 9 ? '9+' : pendingApprovalsCount}
                  </span>
                )}
              </span>

              <span
                className={cn(
                  'af-rail-reveal flex min-w-0 flex-1 items-center gap-2 rounded-full py-1.5 pr-2.5 pl-1 transition-colors duration-150',
                  active
                    ? 'font-semibold text-zinc-50'
                    : 'text-zinc-400 group-hover:bg-[#1e1e26] group-hover:text-zinc-100',
                )}
              >
                <span className="flex-1 truncate">{item.label}</span>
                {badge !== null && (
                  <span
                    className={cn(
                      'min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[0.6875rem] font-semibold tabular-nums',
                      item.id === 'approvals' && pendingApprovalsCount > 0
                        ? 'bg-amber-400/20 text-amber-300'
                        : active
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'bg-[#23232c] text-zinc-300',
                    )}
                  >
                    {badge}
                  </span>
                )}
              </span>
            </button>
          </div>
        );
      })}
    </nav>
  );
}
