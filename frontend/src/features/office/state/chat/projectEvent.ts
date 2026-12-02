import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { WarRoomMessage, WarRoomTone, WarRoomDeepLinkTab } from './types';
import {
  str,
  ROLE_TITLES,
  num,
  eventIso,
} from './eventValues';
import { projectIntakeMessage } from './intakeMessages';
import { projectRemediationMessage } from './remediationMessages';
import { projectPublishingMessage } from './publishingMessages';

export function projectSingleEvent(
  event: IncidentStreamEvent,
  incidentId: string,
  incidentTitle: string,
): WarRoomMessage | null {
  const payload = event.payload;
  const roleSlug = str(payload, 'role');
  const explicitRole = roleSlug ? ROLE_TITLES[roleSlug] : undefined;
  const modelId = str(payload, 'modelId');
  const inputTokens = num(payload, 'inputTokens') ?? 0;
  const outputTokens = num(payload, 'outputTokens') ?? 0;
  const tokens = inputTokens + outputTokens > 0 ? inputTokens + outputTokens : undefined;

  const msg = (
    roleTitle: string,
    tone: WarRoomTone,
    text: string,
    deepLinkTab?: WarRoomDeepLinkTab,
  ): WarRoomMessage => ({
    id: `${incidentId}:${event.sequenceNumber}:${event.eventType}`,
    incidentId,
    incidentTitle,
    sequenceNumber: event.sequenceNumber,
    timestamp: eventIso(event),
    roleTitle,
    eventType: event.eventType,
    tone,
    text,
    ...(modelId ? { modelId } : {}),
    ...(tokens ? { tokens } : {}),
    ...(deepLinkTab ? { deepLinkTab } : {}),
  });

  return projectIntakeMessage(event, explicitRole, msg)
    ?? projectRemediationMessage(event, explicitRole, msg)
    ?? projectPublishingMessage(event, explicitRole, msg);
}
