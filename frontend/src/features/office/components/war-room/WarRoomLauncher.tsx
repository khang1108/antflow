import type { Dispatch, SetStateAction } from 'react';
import { MessageSquare } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

interface WarRoomLauncherProps {
  collapsed: boolean;
  setCollapsed: Dispatch<SetStateAction<boolean>>;
  setUnreadCount: Dispatch<SetStateAction<number>>;
  isReconnecting: boolean;
  messageCount: number;
  unreadCount: number;
}

export function WarRoomLauncher({
  collapsed,
  setCollapsed,
  setUnreadCount,
  isReconnecting,
  messageCount,
  unreadCount,
}: WarRoomLauncherProps) {
  return (
    <button
      type="button"
      data-testid="soc-war-room-toggle"
      data-state={collapsed ? 'visible' : 'hidden'}
      aria-hidden={!collapsed}
      tabIndex={collapsed ? 0 : -1}
      onClick={() => {
        setCollapsed(false);
        setUnreadCount(0);
      }}
      className="war-room-launcher pointer-events-auto absolute right-0 bottom-0 inline-flex items-center gap-2.5 rounded-full border border-[rgba(63,63,70,0.55)] bg-[rgba(17,17,21,0.94)] py-2 pr-3.5 pl-2.5 text-xs font-medium text-zinc-100 shadow-[0_18px_42px_-14px_rgba(0,0,0,0.58)] backdrop-blur-[18px] hover:border-zinc-500/70 hover:bg-[#191920] active:scale-[0.97]"
    >
      <span className="relative grid h-7 w-7 place-items-center rounded-full bg-[#1c1c24] text-sky-300 ring-1 ring-[#2c2c35]">
        <MessageSquare className="h-3.5 w-3.5" />
        <span
          className={cn(
            'absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#111115]',
            isReconnecting ? 'bg-amber-400' : 'bg-emerald-400',
          )}
        />
      </span>
      <span className="font-semibold tracking-tight">SOC War Room</span>
      <span className="rounded-full bg-[#1e1e26] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300 tabular-nums">
        {messageCount}
      </span>
      {unreadCount > 0 && (
        <span className="rounded-full bg-sky-400 px-1.5 py-0.5 font-mono text-[0.65rem] font-bold text-zinc-950 tabular-nums">
          +{unreadCount}
        </span>
      )}
    </button>
  );
}
