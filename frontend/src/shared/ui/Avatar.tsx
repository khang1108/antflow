import type { WorkerAccentColor } from '@domain/index';
import { cn } from '@/shared/lib/cn';

const ACCENT_MAP: Record<WorkerAccentColor, string> = {
  purple: 'bg-gradient-to-br from-[#806bd5] to-[#473c8b]',
  teal: 'bg-gradient-to-br from-[#338b98] to-[#22575d]',
  blue: 'bg-gradient-to-br from-[#4a80c6] to-[#304b87]',
  pink: 'bg-gradient-to-br from-[#af648c] to-[#75416b]',
};

interface AvatarProps {
  initials: string;
  src?: string;
  color?: WorkerAccentColor;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 'h-6 w-6 rounded-md text-[10px]',
  sm: 'h-7 w-7 rounded-lg text-[10px]',
  md: 'h-9 w-9 rounded-[11px] text-xs',
  lg: 'h-16 w-16 rounded-[18px] text-2xl',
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
        'inline-grid flex-none place-items-center overflow-hidden font-bold text-white select-none',
        !src && ACCENT_MAP[color],
        src && 'bg-[#10192b]',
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
