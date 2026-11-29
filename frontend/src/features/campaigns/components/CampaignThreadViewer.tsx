import { useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { CampaignDialog } from './CampaignDialog';
import { RemediationArtifactInspector } from './RemediationArtifactInspector';
import { recordedThread } from '../model/campaignThreads';
import type { projectCampaign } from '../model/campaignWorkspace';

export function CampaignThreadViewer({ eventId, snapshot, onClose }: { eventId: string | null; snapshot: ReturnType<typeof projectCampaign>; onClose: () => void }) {
  const [artifactId, setArtifactId] = useState<string | null>(null);
  const thread = recordedThread(snapshot, eventId);
  return <CampaignDialog open={eventId !== null} title="Recorded handoff thread · Demo" onClose={onClose}>
    {artifactId ? <RemediationArtifactInspector artifactId={artifactId} snapshot={snapshot} onClose={() => setArtifactId(null)} closeLabel="Back to recorded thread" /> : !thread ? <p role="status">Selected record/thread unavailable at this cursor. No fallback or fabricated conversation is supplied.</p> : <>
      <p>{thread.explicitGroup ? 'Records share an explicitly supplied thread ID.' : 'Only this recorded handoff is supplied; no conversation/thread grouping is invented.'} Read-only public summaries, not private reasoning.</p>
      {thread.events.map((event) => <article key={event.id}><h3>{event.title}</h3><p>{event.actor} · {event.time} · {event.sessionId ?? 'No session identity supplied'}</p><p>{event.detail}</p></article>)}
      <h3>Artifact handoffs</h3>
      {thread.artifactIds.length === 0 ? <p>No artifact handoff references supplied.</p> : thread.artifactIds.map((id) => {
        const artifact = snapshot.remediation.flatMap((branch) => branch.artifacts).find((item) => item.id === id);
        return <p key={id}><Button size="xs" variant="secondary" disabled={!artifact} onClick={() => setArtifactId(id)}>{artifact?.label ?? `Artifact unavailable: ${id}`}</Button></p>;
      })}
      <p>Artifact preview stays inside this dialog. Your Campaign selection, perspective, cursor and focus remain unchanged; closing restores the opening control.</p>
    </>}
  </CampaignDialog>;
}
