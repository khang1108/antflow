import {
  Network,
  ShieldCheck
} from 'lucide-react';
import type { Dispatch, KeyboardEvent } from 'react';
import { createCampaignReplayClock } from '../../model/campaignReplayClock';
import {
  projectCampaign,
  type CampaignRecord,
  type CampaignView,
  type CampaignWorkspaceAction,
  type CampaignWorkspaceState
} from '../../model/campaignWorkspace';
import { CompletedAgents } from '../CampaignAttempts';

const VIEWS: { id: CampaignView; label: string; icon: typeof Network }[] = [
  { id: 'swarm', label: 'Swarm', icon: Network },
  { id: 'evidence', label: 'Findings & Evidence', icon: ShieldCheck },
];

function onTabKey(
  event: KeyboardEvent<HTMLButtonElement>,
  index: number,
  dispatch: Dispatch<CampaignWorkspaceAction>,
) {
  let next: number;
  if (event.key === 'ArrowRight') next = (index + 1) % VIEWS.length;
  else if (event.key === 'ArrowLeft')
    next = (index + VIEWS.length - 1) % VIEWS.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = VIEWS.length - 1;
  else return;
  const nextView = VIEWS[next];
  if (!nextView) return;
  event.preventDefault();
  dispatch({ type: 'select-view', view: nextView.id });
  document.getElementById(`campaign-tab-${nextView.id}`)?.focus();
}

export function CampaignCanvasBar({
  campaign,
  state,
  dispatch,
  snapshot,
  replayClock,
}: {
  campaign: CampaignRecord;
  state: CampaignWorkspaceState;
  dispatch: Dispatch<CampaignWorkspaceAction>;
  snapshot: ReturnType<typeof projectCampaign>;
  replayClock: ReturnType<typeof createCampaignReplayClock>;
}) {
  return (
    <div className="campaign-canvas-bar">
      <div
        className="campaign-view-tabs"
        role="tablist"
        aria-label="Campaign perspectives"
      >
        {VIEWS.map(({ id, label, icon: Icon }, index) => (
          <button
            key={id}
            id={`campaign-tab-${id}`}
            role="tab"
            aria-selected={state.view === id}
            aria-controls="campaign-view-panel"
            tabIndex={state.view === id ? 0 : -1}
            onKeyDown={(event) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) replayClock.pause(); onTabKey(event, index, dispatch); }}
            onClick={() => { replayClock.pause(); dispatch({ type: 'select-view', view: id }); }}
          >
            <Icon size={13} />
            {label}
            {id === 'swarm' && <span className="campaign-tab-count">{snapshot.activeSessions.length}</span>}
            {id === 'evidence' && (
              <span className="campaign-tab-count">
                {snapshot.candidates.length}
                {snapshot.confirmedCandidates.length > 0 ? ` · ${snapshot.confirmedCandidates.length}✓` : ''}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="campaign-canvas-title" title={`${campaign.source} · ${campaign.target} — ${campaign.outcome}`}>
        <h1>{campaign.title}</h1>
        <span className="campaign-canvas-sub">{campaign.source} · {campaign.target}</span>
      </div>
      <div className="campaign-canvas-actions">
        {state.view === 'swarm' && (
          <CompletedAgents
            snapshot={snapshot}
            open={state.expandedGroups.includes('completed-agents')}
            onToggle={() => dispatch({ type: 'toggle-group', groupId: 'completed-agents' })}
            onFocus={(sessionId) => dispatch({ type: 'focus-session', sessionId })}
          />
        )}
      </div>
    </div>
  );
}
