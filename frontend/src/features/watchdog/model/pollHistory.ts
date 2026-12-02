import type {
  WatchdogPollRunDto
} from '@/shared/api/securityApi';

export function formatCompletedAt(iso: string): string {
  const parsed = new Date(iso);
  if(Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTriggerLabel(trigger: WatchdogPollRunDto['trigger']): string {
  switch(trigger) {
    case 'scheduled':
      return 'Scheduled';
    case 'manual':
      return 'Manual';
    case 'onboard':
      return 'Onboard';
    case 'resync':
      return 'Resync';
    default:
      return trigger;
  }
}
