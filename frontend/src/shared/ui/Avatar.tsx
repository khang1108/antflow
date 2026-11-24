import type { WorkerAccentColor } from '@domain/index';
import { cn } from '@/shared/lib/cn';

const ACCENT_MAP: Record<WorkerAccentColor, string> = {
  purple: 'bg-zinc-800 text-zinc-200 ring-1 ring-zinc-700',
  teal: 'bg-zinc-800 text-emerald-300 ring-1 ring-zinc-700',
  blue: 'bg-zinc-800 text-sky-300 ring-1 ring-zinc-700',
  pink: 'bg-zinc-800 text-amber-300 ring-1 ring-zinc-700',
};

interface AvatarProps {
  initials: string;
  src?: string;
  color?: WorkerAccentColor;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 'h-6 w-6 rounded-md text-[0.6875rem]',
  sm: 'h-7 w-7 rounded-md text-[0.6875rem]',
  md: 'h-9 w-9 rounded-lg text-xs',
  lg: 'h-14 w-14 rounded-lg text-xl',
};

export function Avatar({
  initials,
  src,
  color = 'purple',
  size = 'md',
  className,
}: AvatarProps) {
  return (
    <span
      className={cn(
        'inline-grid flex-none place-items-center overflow-hidden font-semibold select-none',
        !src && ACCENT_MAP[color],
        src && 'bg-zinc-900 ring-1 ring-zinc-800',
        SIZE_MAP[size],
        className,
      )}
    >
      {src ? (
        <img src={src} alt={initials} className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </span>
  );
}
