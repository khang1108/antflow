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
    'border border-zinc-100 bg-zinc-100 font-semibold text-zinc-950 shadow-[0_6px_18px_rgba(244,244,245,0.14)] hover:bg-white hover:border-white',
  secondary:
    'border border-[#2b2b34] bg-[#18181f] font-medium text-zinc-200 hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-50',
  ghost:
    'border border-transparent bg-transparent font-medium text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100',
  danger:
    'border border-rose-500/35 bg-rose-500/10 font-medium text-rose-300 hover:border-rose-500/50 hover:bg-rose-500/15 hover:text-rose-200',
  'danger-solid':
    'border border-rose-600 bg-rose-600 font-semibold text-white hover:border-rose-500 hover:bg-rose-500',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-3 text-[0.75rem] gap-1.5',
  sm: 'h-8.5 px-3.5 text-xs gap-1.5',
  md: 'h-9.5 px-4 text-xs gap-2',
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
        'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full whitespace-nowrap transition-[transform,background-color,border-color,color,box-shadow] duration-[140ms] ease-[var(--ease-out)] active:not-disabled:scale-[0.98] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-45',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  );
}
