import { cn } from '@/shared/lib/cn';

const LABEL_MAP: Record<string, string> = {
  draft: 'Draft',
  qualifying: 'Qualifying',
  active: 'Active',
  suspended: 'Suspended',
  retired: 'Retired',
  backlog: 'Backlog',
  queued: 'Queued',
  running: 'Running',
  awaiting_approval: 'Needs approval',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  expired: 'Expired',
  consumed: 'Consumed',
  completed: 'Completed',
  done: 'Done',
  blocked: 'Blocked',
  failed: 'Failed',
  cancelled: 'Cancelled',
  review: 'In review',
  merged: 'Merged',
  closed: 'Closed',
  not_connected: 'Not connected',
  connected: 'Connected',
};

function getToneClasses(status: string): string {
  switch (status) {
    case 'running':
    case 'active':
    case 'approved':
    case 'merged':
    case 'connected':
      return 'border-[#255846] bg-[#16392e] text-[#4bd4ac]';
    case 'awaiting_approval':
    case 'pending':
    case 'review':
    case 'qualifying':
      return 'border-[#62503d] bg-[#3a2f23] text-[#f4be69]';
    case 'blocked':
    case 'rejected':
    case 'failed':
    case 'suspended':
      return 'border-[#5f3947] bg-[#3a2430] text-[#f48b9b]';
    case 'completed':
    case 'done':
    case 'consumed':
      return 'border-[#3d4770] bg-[#252b49] text-[#9eaaff]';
    default:
      return 'border-[#33435b] bg-[#202d41] text-[#9eb0c7]';
  }
}

export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium whitespace-nowrap',
        getToneClasses(status),
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {LABEL_MAP[status] ?? status}
    </span>
  );
}
