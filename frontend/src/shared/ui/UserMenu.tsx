import { useEffect, useRef, useState } from 'react';
import { ChevronsUpDown, LogOut, Settings as SettingsIcon } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

export interface UserMenuProps {
  displayName: string;
  email: string;
  initials: string;
  orgName: string;
  placement?: 'bottom-right' | 'top-left' | 'right-end';
  variant?: 'avatar' | 'sidebar-card' | 'rail';
  onOpenSettings: () => void;
  onSignOut: () => void;
}

const MENU_POSITION_CLASS: Record<NonNullable<UserMenuProps['placement']>, string> = {
  'bottom-right': 'sm:top-full sm:right-0 sm:bottom-auto sm:left-auto sm:mt-2 sm:origin-top-right',
  'top-left': 'sm:bottom-full sm:left-0 sm:mb-2 sm:origin-bottom-left',
  'right-end': 'sm:bottom-0 sm:left-full sm:ml-3 sm:origin-bottom-left',
};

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
      {variant === 'avatar' || variant === 'rail' ? (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Account menu"
          title={`${displayName} (${email})`}
          className={cn(
            'grid place-items-center rounded-full border text-[0.75rem] font-semibold transition-colors',
            variant === 'rail' ? 'h-10 w-10' : 'h-9 w-9',
            open
              ? 'border-zinc-400 bg-zinc-100 text-zinc-950'
              : 'border-[#2c2c35] bg-[#18181f] text-zinc-100 hover:border-zinc-500 hover:bg-[#22222b]',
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
          className="flex w-full items-center gap-2.5 rounded-full border border-[#26262e] bg-[#17171d] px-2.5 py-1.5 text-left text-[0.75rem] transition-colors hover:border-zinc-600 hover:bg-[#1f1f27]"
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#24242d] text-[0.75rem] font-semibold text-zinc-100 ring-1 ring-[#32323d]">
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <b className="block truncate font-medium text-zinc-200">{displayName}</b>
            <small className="block truncate text-[0.6875rem] text-zinc-400">
              {email}
            </small>
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        </button>
      )}

      {open && (
        <div
          role="menu"
          className={cn(
            'user-menu-popover fixed z-50 w-58 rounded-[20px] border border-[var(--border-input)] bg-[#121217] p-1.5 shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.05)] sm:absolute',
            'bottom-16 left-3',
            MENU_POSITION_CLASS[placement],
          )}
        >
          <div className="border-b border-dashed border-[var(--border-subtle-strong)] px-3 py-2.5">
            <p className="truncate text-xs font-medium text-zinc-100">
              {displayName}
            </p>
            <p className="truncate text-[0.75rem] text-zinc-400">{email}</p>
            <p className="mt-0.5 truncate text-[0.6875rem] text-zinc-400">{orgName}</p>
          </div>

          <div className="mt-1.5 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-zinc-300 transition-colors hover:bg-[#1c1c24] hover:text-zinc-100"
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
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-rose-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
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
