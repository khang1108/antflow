import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/shared/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid';
export type ButtonSize = 'xs' | 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border border-zinc-200 bg-zinc-100 font-medium text-zinc-950 hover:bg-white hover:border-white',
  secondary:
    'border border-zinc-800 bg-[#17171b] font-medium text-zinc-200 hover:border-zinc-700 hover:bg-[#1f1f24] hover:text-zinc-50',
  ghost:
    'border border-transparent bg-transparent font-medium text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100',
  danger:
    'border border-rose-500/30 bg-rose-500/10 font-medium text-rose-300 hover:border-rose-500/45 hover:bg-rose-500/15 hover:text-rose-200',
  'danger-solid':
    'border border-rose-600 bg-rose-600 font-medium text-white hover:border-rose-500 hover:bg-rose-500',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-[0.75rem] gap-1.5',
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-xs gap-2',
};

export function Button({
  variant = 'secondary',
  size = 'sm',
  type = 'button',
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md whitespace-nowrap transition-[transform,background-color,border-color,color] duration-[140ms] ease-[var(--ease-out)] active:not-disabled:scale-[0.98] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-45',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  );
}
