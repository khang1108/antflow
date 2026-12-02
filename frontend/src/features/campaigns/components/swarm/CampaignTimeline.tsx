import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import {
  ArrowLeft,
  ArrowRight,
  GitBranch,
  Pause,
  Play,
  Radio
} from 'lucide-react';
import type { Dispatch } from 'react';
import { createCampaignReplayClock } from '../../model/campaignReplayClock';
import {
  projectCampaign,
  type CampaignRecord,
  type CampaignWorkspaceAction,
  type CampaignWorkspaceState
} from '../../model/campaignWorkspace';

export function CampaignTimeline({
  campaign,
  state,
  dispatch,
  snapshot,
  replayClock,
  live,
  playing,
  sourceReady,
  togglePlayback,
  seek,
  selectedEvent,
}: {
  campaign: CampaignRecord;
  state: CampaignWorkspaceState;
  dispatch: Dispatch<CampaignWorkspaceAction>;
  snapshot: ReturnType<typeof projectCampaign>;
  replayClock: ReturnType<typeof createCampaignReplayClock>;
  live: boolean;
  playing: boolean;
  sourceReady: boolean;
  togglePlayback: () => void;
  seek: (cursor: number) => void;
  selectedEvent: CampaignRecord['events'][number] | undefined;
}) {
  return (
    <footer className="campaign-timeline">
      {campaign.events.length === 0 ? (
        <div className="campaign-timeline-bar">
          <div className="campaign-timeline-meta">
            <GitBranch size={13} />
            <h2>Timeline</h2>
          </div>
          <p className="campaign-quiet-note">No recorded events yet.</p>
        </div>
      ) : (
        <div className="campaign-timeline-bar">
          <button
            type="button"
            className={cn('campaign-replay-toggle', playing && 'is-active')}
            aria-label={playing ? 'Pause replay' : 'Play replay'}
            disabled={!sourceReady}
            onClick={togglePlayback}
          >
            {playing ? <Pause size={12} /> : <Play size={12} />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <div className="campaign-timeline-controls">
            <button
              aria-label="Previous recorded event"
              disabled={snapshot.sequence === 0}
              onClick={() => seek(snapshot.sequence - 1)}
            >
              <ArrowLeft size={13} />
            </button>
            <label htmlFor="campaign-cursor" className="sr-only">
              Replay event cursor
            </label>
            <input
              id="campaign-cursor"
              type="range"
              min={0}
              max={campaign.events.length - 1}
              value={snapshot.sequence}
              onChange={(event) => seek(Number(event.target.value))}
            />
            <button
              aria-label="Next recorded event"
              disabled={snapshot.sequence === campaign.events.length - 1}
              onClick={() => seek(snapshot.sequence + 1)}
            >
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="campaign-timeline-meta">
            <span className="campaign-timeline-count">
              {snapshot.sequence + 1}/{campaign.events.length}
            </span>
            <strong className="campaign-timeline-current" title={selectedEvent?.title}>
              {selectedEvent?.title}
            </strong>
            <span className="campaign-timeline-time">{selectedEvent?.time}</span>
          </div>
          <div className="campaign-timeline-status">
            {state.cursor !== null ? (
              <>
                <span className="campaign-read-only">Replay · read-only</span>
                <span className="campaign-new-records" role="status">
                  {Math.max(0, campaign.events.length - snapshot.sequence - 1)} newer records
                </span>
                <Button
                  size="xs"
                  onClick={() => { replayClock.pause(); dispatch({ type: 'back-to-live' }); }}
                >
                  {live ? 'Back to Live' : 'Back to latest'} <ArrowRight size={12} />
                </Button>
              </>
            ) : (
              <span className="campaign-timeline-live">
                <Radio size={11} />
                {live ? 'Live' : 'Latest'}
              </span>
            )}
          </div>
        </div>
      )}
    </footer>
  );
}
