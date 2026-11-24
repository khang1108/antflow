import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';

export interface PublishBlock {
  reason: string;
  occurredAt?: string;
}

/** Events that mean the publish stage got past its blocker. */
const UNBLOCKING_EVENTS = new Set(['DRAFT_PR_AUTO_OPENED', 'APPROVAL_REQUIRED', 'PR_MERGED']);

/**
 * Folds one stream event into the "publish blocked" state. The pipeline reports a failed publish
 * only as an AUDIT_FAILED event (stage `publish`) and leaves the incident in contained_remediating,
 * so without this the incident looks like it is still running.
 */
export function nextPublishBlock(prev: PublishBlock | null, event: IncidentStreamEvent): PublishBlock | null {
  if (UNBLOCKING_EVENTS.has(event.eventType)) return null;
  if (event.eventType !== 'AUDIT_FAILED' || event.payload?.stage !== 'publish') return prev;
  const reason = typeof event.payload.reason === 'string' ? event.payload.reason : 'Publication failed';
  return { reason, occurredAt: event.occurredAt ?? event.createdAt };
}
