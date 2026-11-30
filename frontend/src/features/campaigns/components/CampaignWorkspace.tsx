import { useEffect, useMemo, useState, useSyncExternalStore, type Dispatch, type KeyboardEvent } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  GitBranch,
  MessageSquare,
  Network,
  Pause,
  Play,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { cn } from '@/shared/lib/cn';
import type { CampaignSourceSnapshot } from '../data/campaignSource';
import { CampaignSourceState } from './CampaignSourceState';
import { CandidateEvidence } from './CandidateEvidence';
import { CampaignBlackboard, ObservationInspector } from './CampaignBlackboard';
import { CoverageInspector } from './CampaignCoverage';
import { CompletedAgents } from './CampaignAttempts';
import { CampaignGraphFit } from './CampaignGraphFit';
import { deriveCampaignFocus, eventMatchesFocus, type CampaignFocusKind } from '../model/campaignFocus';
import { CampaignFocusContext } from './CampaignFocusContext';
import { AdvisoryChain } from './AdvisoryChain';
import { AdvisoryResultSummary } from './AdvisoryResultSummary';
import { ImpactPanel } from './ImpactPanel';
import { CampaignLinks } from './CampaignLinks';
import { type CampaignNavigationContext, type CampaignNavigationPort } from '../model/campaignNavigation';
import { latestRecordedActivityFocus } from '../model/campaignActivityFocus';
import { CampaignThreadViewer } from './CampaignThreadViewer';
import { recordedThread } from '../model/campaignThreads';
import { createCampaignReplayClock } from '../model/campaignReplayClock';
import { describeAdvisory } from '../model/campaignAssessment';
import {
  projectCampaign,
  type CampaignSession,
  type CampaignView,
  type CampaignWorkspaceAction,
  type CampaignWorkspaceState,
  type CampaignRecord,
} from '../model/campaignWorkspace';
import '../styles/campaigns.css';

type SessionNode = Node<
  { session: CampaignSession; completed: boolean; focused: boolean; related: boolean },
  'campaignSession'
>;

function sessionRoleTone(owner: string): 'recon' | 'red' | 'blue' {
  const lower = owner.toLowerCase();
  if (lower.includes('recon') || lower.includes('intel') || lower.includes('triage')) return 'recon';
  if (lower.includes('blue')) return 'blue';
  return 'red';
}

function CampaignSessionNode({ data }: NodeProps<SessionNode>) {
  const tone = sessionRoleTone(data.session.owner);
  return (
    <div
      className={cn('campaign-session-node', data.focused && 'is-focused', data.related && 'is-related')}
      data-role-tone={tone}
      title={`${data.completed ? 'Completed' : 'Running'} · ${data.session.task}`}
    >
      <Handle type="target" position={Position.Top} />
      <div className="campaign-node-heading">
        <span className={cn('campaign-node-status-dot', data.completed ? 'is-done' : 'is-active')}>
          {data.completed ? (
            <Check size={11} aria-label="Completed" />
          ) : (
            <Radio size={11} className="campaign-node-running" aria-label="Running" />
          )}
        </span>
        <strong>{data.session.role}</strong>
        <span className={cn('campaign-node-badge', data.completed ? 'is-done' : 'is-active')}>
          {data.completed ? 'Done' : 'Active'}
        </span>
      </div>
      <span className="campaign-node-owner">{data.session.owner}</span>
      <span className="campaign-node-task">{data.session.task}</span>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const NODE_TYPES = { campaignSession: CampaignSessionNode };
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

function SessionGraph({
  campaign,
  state,
  dispatch,
}: Pick<WorkspaceProps, 'state' | 'dispatch'> & { campaign: CampaignRecord }) {
  const snapshot = projectCampaign(campaign, state.cursor);
  const focus = deriveCampaignFocus(snapshot, state);
  const graph = useMemo(() => {
    const positions = (() => {
      const children = new Map<string, CampaignSession[]>();
      const roots: CampaignSession[] = [];
      for (const session of snapshot.sessions) {
        if (session.parentId && snapshot.sessions.some((p) => p.id === session.parentId)) {
          const list = children.get(session.parentId) ?? [];
          list.push(session);
          children.set(session.parentId, list);
        } else {
          roots.push(session);
        }
      }
      const pos = new Map<string, { x: number; y: number }>();
      let leafX = 0;
      const place = (session: CampaignSession, depth: number): number => {
        const kids = children.get(session.id) ?? [];
        if (kids.length === 0) {
          const x = leafX * 260;
          leafX += 1;
          pos.set(session.id, { x, y: depth * 125 });
          return x;
        }
        const xs = kids.map((kid) => place(kid, depth + 1));
        const x = (Math.min(...xs) + Math.max(...xs)) / 2;
        pos.set(session.id, { x, y: depth * 125 });
        return x;
      };
      roots.forEach((root) => place(root, 0));
      return pos;
    })();
    const nodes: SessionNode[] = snapshot.sessions.map((session, index) => ({
      id: session.id,
      type: 'campaignSession',
      ariaLabel: `${session.role}, ${session.finishedAt !== undefined && session.finishedAt <= snapshot.sequence ? 'Completed' : 'Running'}, owner ${session.owner}`,
      position: positions.get(session.id) ?? { x: 0, y: index * 120 },
      data: {
        session,
        completed:
          session.finishedAt !== undefined &&
          session.finishedAt <= snapshot.sequence,
        focused: session.id === state.focusedSessionId,
        related: focus?.sessionIds.includes(session.id) ?? false,
      },
    }));
    const edges = snapshot.sessions
      .filter(
        (session) =>
          session.parentId &&
          snapshot.sessions.some((parent) => parent.id === session.parentId),
      )
      .map((session) => ({
        id: `delegation-${session.id}`,
        source: session.parentId!,
        target: session.id,
        type: 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed, color: '#71717a' },
        style: { stroke: '#52525b', strokeWidth: 1.3 },
      }));
    return { nodes, edges };
  }, [snapshot.sessions, snapshot.sequence, state.focusedSessionId, focus]);
  return (
    <div
      className="campaign-graph"
      aria-label="Agent session delegation graph"
    >
      <ReactFlow
        key={campaign.id}
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={NODE_TYPES}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        minZoom={0.3}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        colorMode="dark"
        onNodeClick={(_, node) =>
          dispatch({ type: 'focus-session', sessionId: node.id })
        }
        onPaneClick={() => dispatch({ type: 'focus-session', sessionId: null })}
        proOptions={{ hideAttribution: true }}
      >
        <CampaignGraphFit itemCount={snapshot.sessions.length} />
        <Background color="#29292f" gap={22} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <div className="campaign-graph-caption">
        <GitBranch size={12} />
        Delegation lineage
      </div>
    </div>
  );
}

interface WorkspaceProps {
  state: CampaignWorkspaceState;
  dispatch: Dispatch<CampaignWorkspaceAction>;
  source: CampaignSourceSnapshot;
  navigationContext?: CampaignNavigationContext;
  onNavigate?: CampaignNavigationPort;
  embeddedInOfficeNav?: boolean;
}

export function CampaignWorkspace({ state, dispatch, source, navigationContext, onNavigate, embeddedInOfficeNav = false }: WorkspaceProps) {
  const campaign = source.campaigns.find((item) => item.id === state.campaignId);
  if (!campaign) {
    return (
      <section className="campaign-ui campaign-history" aria-label="Campaign detail">
        {source.status !== 'ready' ? <CampaignSourceState snapshot={source} /> : (
          <div className="campaign-empty" role="status">
            <h2>Selected campaign unavailable</h2>
            <p>The source does not contain this campaign. Choose another record from the selector above.</p>
          </div>
        )}
      </section>
    );
  }
  return <CampaignDetail key={campaign.id} campaign={campaign} state={state} dispatch={dispatch} source={source} navigationContext={navigationContext} onNavigate={onNavigate} embeddedInOfficeNav={embeddedInOfficeNav} />;
}

function CampaignDetail({ campaign, state, dispatch, source, navigationContext, onNavigate, embeddedInOfficeNav = false }: WorkspaceProps & { campaign: CampaignRecord }) {
  const [threadEventId, setThreadEventId] = useState<string | null>(null);
  const [replayClock] = useState(createCampaignReplayClock);
  const playing = useSyncExternalStore(replayClock.subscribe, replayClock.getSnapshot, replayClock.getSnapshot);
  const snapshot = useMemo(() => projectCampaign(campaign, state.cursor), [campaign, state.cursor]);
  const latestRecord = campaign.events.at(-1);
  useEffect(() => {
    if (source.status !== 'ready' || !latestRecord) return;
    dispatch({ type: 'observe-record', campaignId: campaign.id, recordId: latestRecord.id, focus: state.followLive ? latestRecordedActivityFocus(snapshot) : null });
  }, [campaign.id, latestRecord, source.status, state.followLive, snapshot, dispatch]);

  const count = campaign.events.length;
  const sourceReady = source.status === 'ready' && threadEventId === null && count > 1;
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
  const advisoryResult = describeAdvisory(snapshot, campaign.tier);
  const hasAdvisory = Boolean(snapshot.advisory || campaign.source === 'Advisory');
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
        synthetic data, no live requests or backend actions.{' '}
        <strong>{snapshot.candidates.length}</strong> candidates,{' '}
        <strong>{snapshot.confirmedCandidates.length}</strong> recorded confirmations.
      </span>
      {source.status !== 'ready' && <CampaignSourceState snapshot={source} />}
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
              {!embeddedInOfficeNav && (
                <span className="campaign-canvas-sub">{campaign.source} · {campaign.target}</span>
              )}
            </div>
            <div className="campaign-canvas-actions">
              {state.view === 'swarm' && (
                <CompletedAgents snapshot={snapshot} open={state.expandedGroups.includes('completed-agents')} onToggle={() => dispatch({ type: 'toggle-group', groupId: 'completed-agents' })} onFocus={(sessionId) => dispatch({ type: 'focus-session', sessionId })} />
              )}
            </div>
          </div>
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
                <CampaignLinks campaign={campaign} sequence={snapshot.sequence} context={navigationContext} onNavigate={onNavigate} />
                {hasAdvisory && (
                  <div className="campaign-assessment-grid">
                    <div>
                      <AdvisoryChain assessment={snapshot.advisory} evidence={snapshot.evidence} onFocusEvidence={(evidenceId) => dispatch({ type: 'focus-evidence', evidenceId })} />
                      <AdvisoryResultSummary result={advisoryResult} onFocusCandidate={(candidateId) => dispatch({ type: 'focus-candidate', candidateId })} />
                    </div>
                    <ImpactPanel assessment={snapshot.impact} evidence={snapshot.evidence} onFocusEvidence={(evidenceId) => dispatch({ type: 'focus-evidence', evidenceId })} />
                  </div>
                )}
                <CandidateEvidence
                  snapshot={snapshot}
                  selectedId={state.focusedCandidateId}
                  onSelect={(candidateId) => dispatch({ type: 'focus-candidate', candidateId })}
                  relatedCandidateIds={focus?.candidateIds ?? []}
                  onFocusEvidence={(evidenceId) => dispatch({ type: 'focus-evidence', evidenceId })}
                  tier={campaign.tier}
                  expandedGroups={state.expandedGroups}
                  onToggleGroup={(groupId) => dispatch({ type: 'toggle-group', groupId })}
                />
                {!hasAdvisory && snapshot.impact && (
                  <ImpactPanel assessment={snapshot.impact} evidence={snapshot.evidence} onFocusEvidence={(evidenceId) => dispatch({ type: 'focus-evidence', evidenceId })} />
                )}
              </div>
            )}
          </div>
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
                        {source.status === 'ready' ? 'Back to Live' : 'Back to latest cached'} <ArrowRight size={12} />
                      </Button>
                    </>
                  ) : (
                    <span className="campaign-timeline-live">
                      <Radio size={11} />
                      Live
                    </span>
                  )}
                </div>
              </div>
            )}
          </footer>
        </div>
        <aside
          className="campaign-communication"
          aria-label="Agent communication"
        >
          {state.focusedObservationId !== null ? (
            <ObservationInspector snapshot={snapshot} selectedId={state.focusedObservationId} onFocus={focusEntity} onClose={() => dispatch({ type: 'focus-observation', observationId: null })} />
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
                  <CampaignBlackboard snapshot={snapshot} selectedId={state.focusedObservationId} relatedIds={focus?.observationIds ?? []} onInspect={(observationId) => dispatch({ type: 'focus-observation', observationId })} />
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
                          <Button
                            size="xs"
                            variant="ghost"
                            className="campaign-thread-icon-btn"
                            aria-label="Open recorded handoff thread"
                            title="Open recorded handoff thread"
                            disabled={!recordedThread(snapshot, event.id)}
                            onClick={() => { dispatch({ type: 'follow-live', enabled: false }); setThreadEventId(event.id); }}
                          >
                            <ArrowUpRight size={13} />
                          </Button>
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
                    disabled={!state.followLive && source.status !== 'ready'}
                    onClick={() => { replayClock.pause(); dispatch({ type: 'follow-live', enabled: !state.followLive }); }}
                  >
                    {state.followLive ? 'Following Live' : 'Follow Live focus'}
                  </Button>
                </div>
              )}
            </>
          )}
        </aside>
      </div>
      <CampaignThreadViewer key={threadEventId ?? 'closed-thread'} eventId={threadEventId} snapshot={snapshot} onClose={() => setThreadEventId(null)} />
    </section>
  );
}
