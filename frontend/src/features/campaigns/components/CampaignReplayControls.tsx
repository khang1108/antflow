import { useEffect, useSyncExternalStore, type Dispatch } from 'react';
import { Button } from '@/shared/ui/Button';
import type { CampaignReplayClock } from '../model/campaignReplayClock';
import type { CampaignRecord, CampaignWorkspaceAction, CampaignWorkspaceState, projectCampaign } from '../model/campaignWorkspace';

export function CampaignReplayControls({ clock, campaign, snapshot, state, sourceReady, dispatch, onSeek }: {
  clock: CampaignReplayClock; campaign: CampaignRecord; snapshot: ReturnType<typeof projectCampaign>; state: CampaignWorkspaceState;
  sourceReady: boolean; dispatch: Dispatch<CampaignWorkspaceAction>; onSeek: (cursor: number) => void;
}) {
  const playing = useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot);
  const count = campaign.events.length;
  useEffect(() => {
    clock.configure({ cursor: state.cursor, eventCount: count, eligible: sourceReady && state.view === 'replay', onAdvance: (cursor) => dispatch({ type: 'seek', cursor, eventCount: count }) });
  }, [clock, state.cursor, state.view, count, sourceReady, dispatch]);
  useEffect(() => {
    const visibility = () => clock.setVisible(!document.hidden);
    visibility(); document.addEventListener('visibilitychange', visibility);
    return () => { document.removeEventListener('visibilitychange', visibility); clock.pause(); };
  }, [clock]);
  const canNavigate = sourceReady && state.view === 'replay' && count > 0;
  const canPlay = canNavigate && state.cursor !== null && state.cursor < count - 1;
  if (state.view !== 'replay') return null;
  return <div className="campaign-replay-controls" aria-label="Local replay playback controls">
    <Button size="xs" variant="secondary" disabled={!canNavigate} onClick={() => onSeek(0)}>Replay from start</Button>
    <Button size="xs" disabled={!playing && !canPlay} onClick={() => playing ? clock.pause() : clock.play()}>{playing ? 'Pause replay' : 'Play replay'}</Button>
    <label>Record<select aria-label="Seek replay record" disabled={!canNavigate} value={state.cursor ?? ''} onChange={(event) => { const value = Number(event.target.value); if (event.target.value !== '' && Number.isInteger(value) && value >= 0 && value < count) onSeek(value); }}><option value="">Latest / Live</option>{campaign.events.map((event, index) => <option key={event.id} value={index}>Record {index + 1}{index <= snapshot.sequence ? ` · ${event.title}` : ' · newer record (details not shown)'}</option>)}</select></label>
    <label>Phase<select aria-label="Seek replay phase" disabled={!canNavigate} value="" onChange={(event) => { const index = snapshot.events.findIndex((item) => event.target.value === 'unknown' ? item.phase === undefined : item.phase === event.target.value); if (index >= 0) onSeek(index); }}><option value="">Jump to phase</option>{(['discovery', 'remediation', 'unknown'] as const).map((phase) => <option key={phase} value={phase} disabled={!snapshot.events.some((event) => phase === 'unknown' ? event.phase === undefined : event.phase === phase)}>{phase === 'unknown' ? 'Phase not provided' : phase}</option>)}</select></label>
    <label>Visible branch<select aria-label="Seek replay branch" disabled={!canNavigate} value="" onChange={(event) => { const branch = snapshot.remediation.find((item) => item.id === event.target.value); if (branch) onSeek(branch.createdAt); }}><option value="">Jump to known branch</option>{snapshot.remediation.map((branch) => <option key={branch.id} value={branch.id}>{branch.findingId}</option>)}</select></label>
    <span>Playback is local observation, never agent pause/stop/resume. Switch to Replay to play.</span>
  </div>;
}
