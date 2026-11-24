import { cn } from '@/shared/lib/cn';
import { formatStatusLabel } from './statusLabels';

function getDotClass(status: string): string {
  switch (status) {
    case 'active':
    case 'approved':
    case 'merged':
    case 'connected':
    case 'resolved':
    case 'pr_opened':
    case 'completed':
    case 'done':
    case 'verified':
    case 'held':
      return 'bg-emerald-400';
    case 'awaiting_approval':
    case 'pending':
    case 'review':
    case 'qualifying':
    case 'queued':
    case 'exploiting':
    case 'contained_remediating':
      return 'bg-amber-400';
    case 'blocked':
    case 'rejected':
    case 'failed':
    case 'suspended':
    case 'escalated':
    case 'revoked':
    case 'bypassed':
      return 'bg-rose-400';
    case 'running':
    case 'triaging':
    case 'received':
      return 'bg-sky-400';
    default:
      return 'bg-zinc-500';
  }
}

interface StatusPillProps {
  status: string;
  subtle?: boolean;
  className?: string;
}

export function StatusPill({ status, subtle = false, className }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap text-[0.75rem] font-medium',
        subtle
          ? 'text-zinc-300'
          : 'rounded-md border border-zinc-800 bg-[#17171b] px-2 py-0.5 text-zinc-300',
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', getDotClass(status))} />
      {formatStatusLabel(status)}
    </span>
  );
}
