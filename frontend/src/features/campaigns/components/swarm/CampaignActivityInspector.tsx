import { Button } from '@/shared/ui/Button';
import {
  MessageSquare
} from 'lucide-react';
import type { Dispatch } from 'react';
import { deriveCampaignFocus, type CampaignFocusKind } from '../../model/campaignFocus';
import { createCampaignReplayClock } from '../../model/campaignReplayClock';
import {
  projectCampaign,
  type CampaignWorkspaceAction,
  type CampaignWorkspaceState
} from '../../model/campaignWorkspace';
import { CampaignBlackboard, ObservationInspector } from '../CampaignBlackboard';
import { CoverageInspector } from '../CampaignCoverage';
import { CampaignFocusContext } from '../CampaignFocusContext';

export function CampaignActivityInspector({
  state,
  dispatch,
  snapshot,
  replayClock,
  live,
  focus,
  communication,
  focusEntity,
  coverageBadge,
  isInspectorTab,
}: {
  state: CampaignWorkspaceState;
  dispatch: Dispatch<CampaignWorkspaceAction>;
  snapshot: ReturnType<typeof projectCampaign>;
  replayClock: ReturnType<typeof createCampaignReplayClock>;
  live: boolean;
  focus: ReturnType<typeof deriveCampaignFocus>;
  communication: ReturnType<typeof projectCampaign>['events'];
  focusEntity: (kind: CampaignFocusKind, id: string) => void;
  coverageBadge: string;
  isInspectorTab: boolean;
}) {
  return (
    <aside
      className="campaign-communication"
      aria-label="Agent communication"
    >
      {state.focusedObservationId !== null ? (
        <ObservationInspector
          snapshot={snapshot}
          selectedId={state.focusedObservationId}
          onFocus={focusEntity}
          onClose={() => dispatch({ type: 'focus-observation', observationId: null })}
        />
      ) : (
        <>
          <div className="campaign-inspector-tabs" role="tablist" aria-label="Inspector panels">
            <button
              type="button"
              role="tab"
              aria-selected={state.inspector === 'communication'}
              onClick={() => dispatch({ type: 'select-inspector', inspector: 'communication' })}
            >
              <MessageSquare size={13} />
              Activity
              <span>{communication.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={state.inspector === 'blackboard'}
              onClick={() => dispatch({ type: 'select-inspector', inspector: 'blackboard' })}
            >
              Board
              <span>{snapshot.observations.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-label="Inspect coverage"
              aria-selected={state.inspector === 'coverage'}
              onClick={() => dispatch({ type: 'select-inspector', inspector: 'coverage' })}
            >
              Coverage
              <span>{coverageBadge}</span>
            </button>
          </div>
          {state.inspector === 'coverage' ? (
            <CoverageInspector snapshot={snapshot} onClose={() => dispatch({ type: 'inspect-coverage', open: false })} />
          ) : state.inspector === 'blackboard' ? (
            <div className="campaign-feed">
              <CampaignBlackboard
                snapshot={snapshot}
                selectedId={state.focusedObservationId}
                relatedIds={focus?.observationIds ?? []}
                onInspect={(observationId) => dispatch({ type: 'focus-observation', observationId })}
              />
            </div>
          ) : (
            <>
              <CampaignFocusContext focus={focus} snapshot={snapshot} onFocus={focusEntity} />
              {focus && (
                <div className="campaign-focus-actions">
                  <Button size="xs" variant="ghost" onClick={() => dispatch({ type: 'focus-session', sessionId: null })}>Clear filter</Button>
                </div>
              )}
              <div className="campaign-feed">
                {communication.length === 0 && (
                  <p className="campaign-muted">
                    No recorded communication for this focus.
                  </p>
                )}
                {communication.map((event) => (
                  <article key={event.id}>
                    <div className="campaign-feed-meta">
                      <span className="campaign-actor-chip">{event.actor}</span>
                      <time>{event.time}</time>
                    </div>
                    <div className="campaign-feed-title-row">
                      <strong>{event.title}</strong>
                    </div>
                    <p>{event.detail}</p>
                  </article>
                ))}
              </div>
            </>
          )}
          {isInspectorTab && state.inspector !== 'coverage' && (
            <div className="campaign-communication-footer">
              <Button
                size="xs"
                variant={state.followLive ? 'primary' : 'secondary'}
                aria-pressed={state.followLive}
                disabled={!live && !state.followLive}
                onClick={() => { replayClock.pause(); dispatch({ type: 'follow-live', enabled: !state.followLive }); }}
              >
                {state.followLive ? 'Following Live' : 'Follow Live focus'}
              </Button>
            </div>
          )}
        </>
      )}
    </aside>
  );
}
