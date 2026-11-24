import { useEffect, useRef, useState } from 'react';
import { ChevronsUpDown, LogOut, Settings as SettingsIcon } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

export interface UserMenuProps {
  displayName: string;
  email: string;
  initials: string;
  orgName: string;
  placement?: 'bottom-right' | 'top-left';
  variant?: 'avatar' | 'sidebar-card';
  onOpenSettings: () => void;
  onSignOut: () => void;
}

export function UserMenu({
  displayName,
  email,
  initials,
  orgName,
  placement = 'bottom-right',
  variant = 'avatar',
  onOpenSettings,
  onSignOut,
}: UserMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      {variant === 'avatar' ? (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={open}
          title={`${displayName} (${email})`}
          className={cn(
            'grid h-8 w-8 place-items-center rounded-md bg-zinc-800 text-[0.75rem] font-semibold text-zinc-100 ring-1 transition-colors',
            open ? 'ring-zinc-500' : 'ring-zinc-700 hover:ring-zinc-500',
          )}
        >
          {initials}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={open}
          title={`${displayName} (${email})`}
          className="flex w-full items-center gap-2.5 rounded-md border border-transparent px-2 py-2 text-left text-[0.75rem] transition-colors hover:bg-zinc-800/60"
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-zinc-800 text-[0.75rem] font-semibold text-zinc-100 ring-1 ring-zinc-700">
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <b className="block truncate font-medium text-zinc-200">{displayName}</b>
            <small className="block truncate text-[0.6875rem] text-zinc-500">
              {email}
            </small>
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
        </button>
      )}

      {open && (
        <div
          role="menu"
          className={cn(
            'user-menu-popover absolute z-50 w-56 rounded-lg border border-zinc-800 bg-[#111114] p-1 shadow-2xl shadow-black/70',
            placement === 'bottom-right'
              ? 'top-full right-0 mt-2 origin-top-right'
              : 'bottom-full left-0 mb-2 origin-bottom-left',
          )}
        >
          <div className="border-b border-zinc-800/80 px-2.5 py-2">
            <p className="truncate text-xs font-medium text-zinc-100">
              {displayName}
            </p>
            <p className="truncate text-[0.75rem] text-zinc-400">{email}</p>
            <p className="mt-0.5 truncate text-[0.6875rem] text-zinc-500">{orgName}</p>
          </div>

          <div className="mt-1 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-zinc-300 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
            >
              <SettingsIcon className="h-3.5 w-3.5 text-zinc-400" />
              <span>Settings</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-rose-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
