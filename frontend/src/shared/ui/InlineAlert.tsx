import type { ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

export type InlineAlertTone = 'info' | 'success' | 'warning' | 'danger';

interface InlineAlertProps {
  tone?: InlineAlertTone;
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  role?: 'alert' | 'status';
}

const TONE_STYLES: Record<InlineAlertTone, { border: string; icon: string }> = {
  info: {
    border: 'border-l-zinc-400',
    icon: 'text-zinc-400',
  },
  success: {
    border: 'border-l-emerald-400',
    icon: 'text-emerald-400',
  },
  warning: {
    border: 'border-l-amber-400',
    icon: 'text-amber-400',
  },
  danger: {
    border: 'border-l-rose-400',
    icon: 'text-rose-400',
  },
};

function ToneIcon({ tone, className }: { tone: InlineAlertTone; className: string }) {
  if (tone === 'success') return <CheckCircle2 className={className} />;
  if (tone === 'warning') return <AlertTriangle className={className} />;
  if (tone === 'danger') return <AlertCircle className={className} />;
  return <Info className={className} />;
}

export function InlineAlert({
  tone = 'info',
  title,
  children,
  actions,
  className,
  role = tone === 'danger' ? 'alert' : 'status',
}: InlineAlertProps) {
  const styles = TONE_STYLES[tone];

  return (
    <div
      role={role}
      className={cn(
        'flex flex-wrap items-start justify-between gap-3 rounded-lg border border-zinc-800 border-l-2 bg-[#111114] px-3.5 py-2.5 text-xs text-zinc-300',
        styles.border,
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <ToneIcon tone={tone} className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', styles.icon)} />
        <div className="min-w-0 flex-1">
          {title && <div className="font-medium text-zinc-100">{title}</div>}
          <div className={cn('text-zinc-400', title && 'mt-0.5')}>{children}</div>
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
