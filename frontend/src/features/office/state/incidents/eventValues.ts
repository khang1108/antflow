import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';

export function payloadString(payload: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = payload?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function payloadNumber(payload: Record<string, unknown> | undefined, key: string): number {
  const value = payload?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function eventTimeMs(event: IncidentStreamEvent): number {
  const raw = event.occurredAt ?? event.createdAt;
  const parsed = raw ? Date.parse(raw) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function eventIso(event: IncidentStreamEvent): string {
  return event.occurredAt ?? event.createdAt ?? new Date().toISOString();
}
