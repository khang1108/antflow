import { cn } from '@/shared/lib/cn';

export type AvatarAccentColor = 'purple' | 'teal' | 'blue' | 'pink';

const ACCENT_MAP: Record<AvatarAccentColor, string> = {
  purple: 'bg-[#1b1b22] text-zinc-200 ring-1 ring-[#2c2c35]',
  teal: 'bg-[#1b1b22] text-emerald-300 ring-1 ring-[#2c2c35]',
  blue: 'bg-[#1b1b22] text-sky-300 ring-1 ring-[#2c2c35]',
  pink: 'bg-[#1b1b22] text-amber-300 ring-1 ring-[#2c2c35]',
};

interface AvatarProps {
  initials: string;
  src?: string;
  color?: AvatarAccentColor;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 'h-6 w-6 rounded-full text-[0.6875rem]',
  sm: 'h-7 w-7 rounded-full text-[0.6875rem]',
  md: 'h-9 w-9 rounded-full text-xs',
  lg: 'h-14 w-14 rounded-full text-xl',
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
        src && 'bg-[#18181f] ring-1 ring-[#2c2c35]',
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
