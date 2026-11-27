const LABEL_MAP: Record<string, string> = {
  // Worker & approval lifecycle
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
  revoked: 'Revoked',
  review: 'In review',
  merged: 'Merged',
  closed: 'Closed',
  not_connected: 'Not connected',
  connected: 'Connected',
  verified: 'Verified',
  // Incident statuses
  received: 'Received',
  triaging: 'Triaging',
  not_affected: 'Not affected',
  not_reachable: 'Not reachable',
  unsupported_runtime: 'Unsupported runtime',
  exploiting: 'Exploiting',
  not_exploitable: 'Not exploitable',
  contained_remediating: 'Remediating',
  rolling_out: 'Staging canary',
  reverted: 'Canary failed',
  passed: 'Canary passed',
  confirmed: 'Confirmed',
  rolled_back: 'Rolled back',
  aborted: 'Aborted',
  lifted: 'Lifted',
  blocking: 'Blocking',
  expiring_soon: 'Expiring soon',
  expired_unprotected: 'Expired — no protection',
  pending_approval: 'Pending approval',
  pr_opened: 'PR opened',
  escalated: 'Escalated',
  resolved: 'Resolved',
  // Engagement round statuses
  held: 'Held',
  bypassed: 'Bypassed',
  abandoned: 'Abandoned',
};

export function formatStatusLabel(status: string): string {
  if (LABEL_MAP[status]) return LABEL_MAP[status];
  return status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}
