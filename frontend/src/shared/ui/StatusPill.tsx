import { cn } from '@/shared/lib/cn';
import { formatStatusLabel } from './statusLabels';

type StatusTone = 'emerald' | 'amber' | 'rose' | 'sky' | 'zinc';

function getStatusTone(status: string): StatusTone {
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
    case 'not_present':
    case 'present_not_reachable':
    case 'reachable_not_triggerable':
      return 'emerald';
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
    case 'campaign_started':
    case 'campaign_running':
    case 'under_investigation':
    case 'inconclusive':
    case 'suspicious':
    case 'concurrency_race_burst':
    case 'schema_payload_drift':
    case 'bola_enumeration':
    case 'trust_sequence_drift':
    case 'HIGH':
    case 'MEDIUM':
      return 'amber';
    case 'expired_unprotected':
    case 'rolled_back':
    case 'reverted':
    case 'aborted':
    case 'blocked':
    case 'rejected':
    case 'exploitable':
    case 'failed':
    case 'suspended':
    case 'escalated':
    case 'revoked':
    case 'bypassed':
    case 'likely_attack':
    case 'CRITICAL':
      return 'rose';
    case 'running':
    case 'rolling_out':
    case 'canary':
    case 'starting':
    case 'triaging':
    case 'received':
    case 'already_open':
    case 'LOW':
      return 'sky';
    case 'noise':
    default:
      return 'zinc';
  }
}

const DOT_CLASS: Record<StatusTone, string> = {
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-400',
  rose: 'bg-rose-400',
  sky: 'bg-sky-400',
  zinc: 'bg-zinc-500',
};

const CAPSULE_CLASS: Record<StatusTone, string> = {
  emerald: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
  amber: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
  rose: 'border-rose-400/25 bg-rose-400/10 text-rose-300',
  sky: 'border-sky-400/25 bg-sky-400/10 text-sky-300',
  zinc: 'border-zinc-700/70 bg-zinc-800/70 text-zinc-300',
};

interface StatusPillProps {
  status: string;
  subtle?: boolean;
  className?: string;
}

export function StatusPill({ status, subtle = false, className }: StatusPillProps) {
  const tone = getStatusTone(status);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap text-[0.75rem] font-medium',
        subtle
          ? 'text-zinc-300'
          : cn('rounded-full border px-2.5 py-0.5', CAPSULE_CLASS[tone]),
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOT_CLASS[tone])} />
      {formatStatusLabel(status)}
    </span>
  );
}
