import { CampaignDialog } from './CampaignDialog';
import { recordedThread } from '../model/campaignThreads';
import type { projectCampaign } from '../model/campaignWorkspace';

export function CampaignThreadViewer({ eventId, snapshot, onClose }: { eventId: string | null; snapshot: ReturnType<typeof projectCampaign>; onClose: () => void }) {
  const thread = recordedThread(snapshot, eventId);
  return (
    <CampaignDialog open={eventId !== null} title="Recorded handoff thread" onClose={onClose}>
      {!thread ? (
        <p role="status">Selected record/thread unavailable at this cursor.</p>
      ) : (
        <>
          <p className="campaign-muted">
            {thread.explicitGroup ? 'Records share a thread ID.' : 'Single recorded handoff.'}
          </p>
          {thread.events.map((event) => (
            <article key={event.id}>
              <h3>{event.title}</h3>
              <p>{event.actor} · {event.time} · {event.sessionId ?? 'No session'}</p>
              <p>{event.detail}</p>
            </article>
          ))}
        </>
      )}
    </CampaignDialog>
  );
}
