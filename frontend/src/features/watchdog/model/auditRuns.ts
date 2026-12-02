import { type AuditRunDto } from '@/shared/api/securityApi';

export const SEVERITY_CLASS: Record<string, string> = {
  CRITICAL: 'text-rose-400',
  HIGH: 'text-orange-400',
  MEDIUM: 'text-amber-300',
  LOW: 'text-zinc-400',
};

export function formatRunOptionLabel(run: AuditRunDto): string {
  const parsed = new Date(run.startedAt);
  const stamp = Number.isNaN(parsed.getTime())
    ? run.startedAt
    : parsed.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  return `${run.targetId} · ${run.auditScope} · ${run.status} (${stamp})`;
}

export function mergeAuditRun(list: AuditRunDto[], updated: AuditRunDto): AuditRunDto[] {
  const idx = list.findIndex((item) => item.id === updated.id);
  if(idx === -1) return [updated, ...list];
  const next = [...list];
  next[idx] = updated;
  return next;
}
