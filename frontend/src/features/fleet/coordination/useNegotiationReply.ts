import {
  getIncidentReplyDraft,
  updateIncidentReplyDraft,
  type IncidentReplyDraft
} from '@/features/fleet/coordinationDrafts';
import {
  fleetCoordinationApi,
  type FleetIncident
} from '@/shared/api/fleetCoordinationApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseNegotiationReplyProps {
  replyDrafts: Record<string, IncidentReplyDraft>;
  setReplyDrafts: Dispatch<SetStateAction<Record<string, IncidentReplyDraft>>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setIncidents: Dispatch<SetStateAction<FleetIncident[]>>;
}

export function useNegotiationReply({
  replyDrafts,
  setReplyDrafts,
  setError,
  setIncidents,
}: UseNegotiationReplyProps) {
  const handleNegotiateReply = async (incident: FleetIncident) => {
    const draft = getIncidentReplyDraft(replyDrafts, incident);
    const text = draft.replyBody.trim();
    if(!text || draft.replyBusy) return;
    setReplyDrafts((prev) => updateIncidentReplyDraft(prev, incident, { replyBusy: true }));
    setError(null);
    try {
      const firstChannel = incident.sharedChannels[0];
      const { incident: updated } = await fleetCoordinationApi.postNegotiationMessage(incident.id, {
        fromDepartmentId: draft.fromDepartmentId,
        kind: draft.replyKind,
        body: text,
        ...(firstChannel
          ? { channelRef: `${firstChannel.protocol}:${firstChannel.channelName}` }
          : {}),
      });
      setIncidents((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      setReplyDrafts((prev) =>
        updateIncidentReplyDraft(prev, updated, { replyBody: '', replyBusy: false }),
      );
    } catch(err) {
      setError(err instanceof Error ? err.message : 'Failed to post negotiation message');
      setReplyDrafts((prev) => updateIncidentReplyDraft(prev, incident, { replyBusy: false }));
    }
  };

  return { handleNegotiateReply };
}
