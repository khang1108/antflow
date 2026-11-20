import { useEffect, useRef, useState } from 'react';
import { LogOut, Settings as SettingsIcon } from 'lucide-react';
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
            'grid h-8 w-8 place-items-center rounded-full bg-[#31465f] text-[11px] font-bold text-[#edf3ff] ring-1 transition hover:ring-[#5a79a8]',
            open ? 'ring-[#5a79a8]' : 'ring-[#3c5073]',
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
          className="mt-2 flex w-full items-center gap-2.5 border-t border-[#1c2a42] px-2.5 pt-3 text-left text-[11px] hover:opacity-90"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#31465f] text-[11px] font-bold text-[#edf3ff] ring-1 ring-[#3c5073]">
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-[#edf3ff]">{displayName}</b>
            <small className="block truncate text-[10px] text-[#8898b3]">
              {email}
            </small>
          </span>
          <SettingsIcon className="h-4 w-4 shrink-0 text-[#7285a3]" />
        </button>
      )}

      {open && (
        <div
          role="menu"
          className={cn(
            'user-menu-popover absolute z-50 w-56 rounded-xl border border-[#26344c] bg-[#0f182a] p-1.5 shadow-2xl shadow-black/60',
            placement === 'bottom-right'
              ? 'right-0 top-full mt-2 origin-top-right'
              : 'bottom-full left-0 mb-2 origin-bottom-left',
          )}
        >
          <div className="border-b border-[#1c2a42] px-2.5 py-2">
            <p className="truncate text-xs font-semibold text-[#edf3ff]">
              {displayName}
            </p>
            <p className="truncate text-[11px] text-[#8898b3]">{email}</p>
            <p className="mt-0.5 truncate text-[10px] text-[#64748b]">{orgName}</p>
          </div>

          <div className="mt-1 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-[#c7d4ea] transition hover:bg-[#18253d] hover:text-white"
            >
              <SettingsIcon className="h-3.5 w-3.5 text-[#8898b3]" />
              <span>Settings</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-rose-300 transition hover:bg-rose-500/10 hover:text-rose-200"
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
