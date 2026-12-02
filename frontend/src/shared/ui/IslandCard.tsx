import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

interface IslandCardProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
  hoverable?: boolean;
  as?: 'section' | 'div' | 'article';
}

export function IslandCard({
  children,
  hoverable = false,
  as: Tag = 'section',
  className,
  ...props
}: IslandCardProps) {
  return (
    <Tag
      className={cn('af-island', hoverable && 'af-island-hover', className)}
      {...props}
    >
      {children}
    </Tag>
  );
}

interface SubCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function SubCard({ children, className, ...props }: SubCardProps) {
  return (
    <div className={cn('af-subcard', className)} {...props}>
      {children}
    </div>
  );
}

export type InsightCardTone = 'emerald' | 'amber' | 'rose' | 'neutral';

const INSIGHT_TONE_CLASS: Record<InsightCardTone, string> = {
  emerald: 'af-insight-emerald',
  amber: 'af-insight-amber',
  rose: 'af-insight-rose',
  neutral: '',
};

const INSIGHT_ICON_CLASS: Record<InsightCardTone, string> = {
  emerald: 'text-emerald-400',
  amber: 'text-amber-400',
  rose: 'text-rose-400',
  neutral: 'text-zinc-300',
};

interface InsightCardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: InsightCardTone;
  icon?: ReactNode;
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
}

export function InsightCard({
  tone = 'neutral',
  icon,
  title,
  children,
  actions,
  className,
  ...props
}: InsightCardProps) {
  return (
    <div
      className={cn('af-insight-card px-4 py-3.5', INSIGHT_TONE_CLASS[tone], className)}
      {...props}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[0.84rem] font-semibold tracking-[-0.01em] text-zinc-100">
            {icon && (
              <span className={cn('shrink-0', INSIGHT_ICON_CLASS[tone])}>{icon}</span>
            )}
            <span className="truncate">{title}</span>
          </div>
          <div className="mt-1 text-[0.78rem] leading-relaxed text-zinc-400">{children}</div>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function IconCircleButton({
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={cn(
        'inline-grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--border-input)] bg-[#18181e] text-zinc-300 transition-[transform,background-color,border-color,color] duration-[140ms] ease-[var(--ease-out)] hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-100 active:not-disabled:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    />
  );
}
