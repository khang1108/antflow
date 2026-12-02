import type { CampaignDetailDto } from '@/shared/api/campaignsApi';
import { useEffect, useMemo, useReducer, useState, useSyncExternalStore } from 'react';
import { latestRecordedActivityFocus } from '../model/campaignActivityFocus';
import { deriveCampaignFocus, eventMatchesFocus, type CampaignFocusKind } from '../model/campaignFocus';
import { createCampaignReplayClock } from '../model/campaignReplayClock';
import {
  campaignWorkspaceReducer,
  INITIAL_CAMPAIGN_WORKSPACE,
  projectCampaign,
  type CampaignRecord
} from '../model/campaignWorkspace';
import '../styles/campaigns.css';
import { CandidateRow } from './CandidateJudgeList';
import { CampaignActivityInspector } from './swarm/CampaignActivityInspector';
import { CampaignCanvasBar } from './swarm/CampaignCanvasBar';
import { CampaignTimeline } from './swarm/CampaignTimeline';
import { SessionGraph } from './swarm/SessionGraph';
import { WorkspaceProps } from './swarm/workspaceTypes';

/**
 * Swarm view of one real campaign: the delegation tree of its agent runs, a read-only replay over
 * its recorded events, the blackboard, playbook coverage, and the judge sessions per candidate.
 * Replay only moves a cursor over records already loaded; it never calls the backend.
 */
export function CampaignWorkspace({ record, detail, live }: { record: CampaignRecord; detail: CampaignDetailDto; live: boolean }) {
  const [state, dispatch] = useReducer(campaignWorkspaceReducer, { ...INITIAL_CAMPAIGN_WORKSPACE, campaignId: record.id, followLive: live });
  return <SwarmDetail campaign={record} detail={detail} live={live} state={state} dispatch={dispatch} />;
}

function SwarmDetail({ campaign, detail, live, state, dispatch }: WorkspaceProps & { campaign: CampaignRecord; detail: CampaignDetailDto; live: boolean }) {
  const [replayClock] = useState(createCampaignReplayClock);
  const playing = useSyncExternalStore(replayClock.subscribe, replayClock.getSnapshot, replayClock.getSnapshot);
  const snapshot = useMemo(() => projectCampaign(campaign, state.cursor), [campaign, state.cursor]);
  const latestRecord = campaign.events.at(-1);
  useEffect(() => {
    if (!latestRecord) return;
    dispatch({ type: 'observe-record', campaignId: campaign.id, recordId: latestRecord.id, focus: state.followLive ? latestRecordedActivityFocus(snapshot) : null });
  }, [campaign.id, latestRecord, state.followLive, snapshot, dispatch]);

  const count = campaign.events.length;
  const sourceReady = count > 1;
  useEffect(() => {
    replayClock.configure({
      cursor: state.cursor,
      eventCount: count,
      eligible: sourceReady,
      onAdvance: (cursor) => dispatch({ type: 'seek', cursor, eventCount: count }),
    });
  }, [replayClock, state.cursor, count, sourceReady, dispatch]);

  useEffect(() => {
    const visibility = () => replayClock.setVisible(!document.hidden);
    visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      replayClock.pause();
    };
  }, [replayClock]);

  const focus = deriveCampaignFocus(snapshot, state);
  const communication = snapshot.events.filter((event) => eventMatchesFocus(event, focus));
  const focusEntity = (kind: CampaignFocusKind, id: string) => {
    switch (kind) {
      case 'session': dispatch({ type: 'focus-session', sessionId: id }); break;
      case 'candidate': dispatch({ type: 'focus-candidate', candidateId: id }); break;
      case 'observation': dispatch({ type: 'focus-observation', observationId: id }); break;
      case 'task': dispatch({ type: 'focus-task', taskId: id }); break;
      case 'evidence': dispatch({ type: 'focus-evidence', evidenceId: id }); break;
    }
  };
  const selectedEvent = campaign.events[snapshot.sequence] ?? campaign.events[0];
  const seek = (cursor: number) => {
    replayClock.pause();
    dispatch({ type: 'seek', cursor, eventCount: campaign.events.length });
  };
  const togglePlayback = () => {
    if (playing) {
      replayClock.pause();
      return;
    }
    if (state.cursor === null || state.cursor >= count - 1) {
      dispatch({ type: 'seek', cursor: 0, eventCount: count });
      replayClock.configure({
        cursor: 0,
        eventCount: count,
        eligible: sourceReady,
        onAdvance: (cursor) => dispatch({ type: 'seek', cursor, eventCount: count }),
      });
    }
    replayClock.play();
  };

  const coverageBadge = !snapshot.coverageSummary.inventoryKnown
    ? '—'
    : snapshot.coverage.length === 0
      ? '0'
      : `${snapshot.coverageSummary.completed}/${snapshot.coverageSummary.applicable}`;
  const isInspectorTab = state.inspector === 'communication' || state.inspector === 'blackboard' || state.inspector === 'coverage';

  return (
    <section
      className="campaign-ui campaign-workspace af-spatial-canvas"
      aria-label="Live campaign workspace"
    >
      <span className="sr-only">
        <strong>{snapshot.candidates.length}</strong> candidates,{' '}
        <strong>{snapshot.confirmedCandidates.length}</strong> confirmed by the judge.
      </span>
      {state.focusLockRecordId && state.latestRecordId !== state.focusLockRecordId && !state.followLive && (
        <p className="campaign-focus-activity" role="status">
          New activity available; your view/focus stays locked.
        </p>
      )}
      <div className="campaign-content-grid">
        <div
          id="campaign-view-panel"
          role="tabpanel"
          aria-labelledby={`campaign-tab-${state.view}`}
          className="campaign-main-panel"
          data-view={state.view}
        >
          <CampaignCanvasBar campaign={campaign} state={state} dispatch={dispatch} snapshot={snapshot} replayClock={replayClock} />

          <div className="campaign-canvas-body">
            {state.view === 'swarm' && (
              <SessionGraph
                campaign={campaign}
                state={state}
                dispatch={dispatch}
              />
            )}
            {state.view === 'evidence' && (
              <div className="campaign-detail-view campaign-evidence-view">
                <ul className="space-y-2" aria-label="Candidates and judge sessions">
                  {detail.candidates
                    .filter((candidate) => snapshot.candidates.some((visible) => visible.id === candidate.id))
                    .map((candidate) => (
                      <CandidateRow key={candidate.id} candidate={candidate} judge={detail.judgeSessions[candidate.id] ?? []} />
                    ))}
                  {snapshot.candidates.length === 0 && <li className="campaign-muted">No candidate submitted at this point of the campaign.</li>}
                </ul>
              </div>
            )}
          </div>
          <CampaignTimeline
            campaign={campaign}
            state={state}
            dispatch={dispatch}
            snapshot={snapshot}
            replayClock={replayClock}
            live={live}
            playing={playing}
            sourceReady={sourceReady}
            togglePlayback={togglePlayback}
            seek={seek}
            selectedEvent={selectedEvent}
          />

        </div>
        <CampaignActivityInspector
          state={state}
          dispatch={dispatch}
          snapshot={snapshot}
          replayClock={replayClock}
          live={live}
          focus={focus}
          communication={communication}
          focusEntity={focusEntity}
          coverageBadge={coverageBadge}
          isInspectorTab={isInspectorTab}
        />

      </div>
    </section>
  );
}
