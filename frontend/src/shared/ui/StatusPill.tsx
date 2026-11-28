import { cn } from '@/shared/lib/cn';
import { formatStatusLabel } from './statusLabels';

function getDotClass(status: string): string {
  switch (status) {
    case 'active':
    case 'blocking':
    case 'approved':
    case 'merged':
    case 'connected':
    case 'resolved':
    case 'pr_opened':
    case 'completed':
    case 'done':
    case 'verified':
    case 'held':
    case 'confirmed':
    case 'passed':
    case 'immune':
      return 'bg-emerald-400';
    case 'awaiting_approval':
    case 'pending':
    case 'review':
    case 'qualifying':
    case 'queued':
    case 'exploiting':
    case 'contained_remediating':
    case 'pending_approval':
    case 'expiring_soon':
    case 'paused':
    case 'incident_opened':
    case 'HIGH':
    case 'MEDIUM':
      return 'bg-amber-400';
    case 'expired_unprotected':
    case 'rolled_back':
    case 'reverted':
    case 'aborted':
    case 'blocked':
    case 'rejected':
    case 'failed':
    case 'suspended':
    case 'escalated':
    case 'revoked':
    case 'bypassed':
    case 'likely_attack':
    case 'CRITICAL':
      return 'bg-rose-400';
    case 'running':
    case 'rolling_out':
    case 'canary':
    case 'starting':
    case 'triaging':
    case 'received':
    case 'already_open':
    case 'LOW':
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
