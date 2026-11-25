import type { FleetIncident, NegotiationMessageKind } from '@/shared/api/fleetCoordinationApi';

export interface IncidentReplyDraft {
  fromDepartmentId: string;
  replyKind: NegotiationMessageKind;
  replyBody: string;
  replyBusy: boolean;
}

export function getIncidentDepartmentOptions(incident: Pick<FleetIncident, 'affectedDepartments'>): string[] {
  const seen = new Set<string>(['fleet-command']);
  const options = ['fleet-command'];
  for (const dept of incident.affectedDepartments) {
    if (!seen.has(dept)) {
      seen.add(dept);
      options.push(dept);
    }
  }
  return options;
}

export function getIncidentReplyDraft(
  drafts: Readonly<Record<string, IncidentReplyDraft>>,
  incident: Pick<FleetIncident, 'id' | 'affectedDepartments'>,
): IncidentReplyDraft {
  const defaultDept = incident.affectedDepartments[0] ?? 'fleet-command';
  const existing = drafts[incident.id];
  if (!existing) {
    return {
      fromDepartmentId: defaultDept,
      replyKind: 'agreed',
      replyBody: '',
      replyBusy: false,
    };
  }
  const validDepts = getIncidentDepartmentOptions(incident);
  return {
    fromDepartmentId: validDepts.includes(existing.fromDepartmentId)
      ? existing.fromDepartmentId
      : defaultDept,
    replyKind: existing.replyKind,
    replyBody: existing.replyBody,
    replyBusy: existing.replyBusy,
  };
}

export function updateIncidentReplyDraft(
  drafts: Readonly<Record<string, IncidentReplyDraft>>,
  incident: Pick<FleetIncident, 'id' | 'affectedDepartments'>,
  patch: Partial<IncidentReplyDraft>,
): Record<string, IncidentReplyDraft> {
  const current = getIncidentReplyDraft(drafts, incident);
  return {
    ...drafts,
    [incident.id]: {
      ...current,
      ...patch,
    },
  };
}
