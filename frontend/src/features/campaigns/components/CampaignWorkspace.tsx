import { useEffect, useMemo, useState, type Dispatch, type KeyboardEvent } from 'react';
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
  Check,
  ChevronRight,
  FlaskConical,
  GitBranch,
  History,
  MessageSquare,
  Network,
  Radio,
  ScanLine,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { cn } from '@/shared/lib/cn';
import type { CampaignSourceSnapshot } from '../data/campaignSource';
import { CampaignSourceState } from './CampaignSourceState';
import { CandidateEvidence } from './CandidateEvidence';
import { CampaignBlackboard, ObservationInspector } from './CampaignBlackboard';
import { CoverageInspector, CoverageSummary } from './CampaignCoverage';
import { CompletedAgents } from './CampaignAttempts';
import { CampaignExecution } from './CampaignExecution';
import { CampaignGraphFit } from './CampaignGraphFit';
import { deriveCampaignFocus, eventMatchesFocus, type CampaignFocusKind } from '../model/campaignFocus';
import { CampaignFocusContext } from './CampaignFocusContext';
import { AdvisoryChain } from './AdvisoryChain';
import { AdvisoryResultSummary } from './AdvisoryResultSummary';
import { ImpactPanel } from './ImpactPanel';
import { CampaignLinks } from './CampaignLinks';
import { filterCampaignHistory, HISTORY_OUTCOMES } from '../model/campaignHistory';
import { resolveCampaignLinks, type CampaignNavigationContext, type CampaignNavigationPort } from '../model/campaignNavigation';
import { feedbackScope, type CampaignCommandPort } from '../model/campaignCommands';
import type { DemoCampaignCommandPort } from '../data/demoCampaignCommands';
import { SessionSteering } from './SessionSteering';
import { MissedBugReporter } from './MissedBugReporter';
import { TargetSecuritySettings } from './TargetSecuritySettings';
import { PlaybookManager } from '@/features/playbooks/components/PlaybookManager';
import { BenchmarkReportViewer } from '@/features/benchmarks/components/BenchmarkReportViewer';
import { CampaignContextTools } from './CampaignContextTools';
import { RemediationBranches } from './RemediationBranches';
import { campaignSessionPositions } from '../model/campaignSessionLayout';
import { RemediationArtifactInspector } from './RemediationArtifactInspector';
import { latestRecordedActivityFocus } from '../model/campaignActivityFocus';
import { CampaignThreadViewer } from './CampaignThreadViewer';
import { recordedThread } from '../model/campaignThreads';
import { createCampaignReplayClock } from '../model/campaignReplayClock';
import { CampaignReplayControls } from './CampaignReplayControls';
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

function CampaignSessionNode({ data }: NodeProps<SessionNode>) {
  return (
    <div
      className={cn('campaign-session-node', data.focused && 'is-focused', data.related && 'is-related')}
      title={`${data.completed ? 'Completed' : 'Running'} · ${data.session.task}`}
    >
      <Handle type="target" position={Position.Top} />
      <div className="campaign-node-heading">
        {data.completed ? (
          <Check size={13} aria-label="Completed" />
        ) : (
          <Radio
            size={13}
            className="campaign-node-running"
            aria-label="Running"
          />
        )}
        <strong>{data.session.role}</strong>
      </div>
      <span className="campaign-node-owner">{data.session.owner}</span>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
const NODE_TYPES = { campaignSession: CampaignSessionNode };
const VIEWS: { id: CampaignView; label: string; icon: typeof Network }[] = [
  { id: 'swarm', label: 'Swarm Network', icon: Network },
  { id: 'execution', label: 'Execution', icon: ScanLine },
  { id: 'evidence', label: 'Evidence', icon: ShieldCheck },
  { id: 'replay', label: 'Replay', icon: History },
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
    const positions = campaignSessionPositions(snapshot.sessions);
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
      aria-label="Demo agent session delegation graph"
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
        <GitBranch size={13} />
        Delegation lineage · not a request trace
      </div>
    </div>
  );
}

interface WorkspaceProps {
  state: CampaignWorkspaceState;
  dispatch: Dispatch<CampaignWorkspaceAction>;
  source: CampaignSourceSnapshot;
  onPreview?: () => void;
  navigationContext?: CampaignNavigationContext;
  onNavigate?: CampaignNavigationPort;
  commandPort?: CampaignCommandPort;
  demoCommands?: DemoCampaignCommandPort;
}

export function CampaignHistory({ state, dispatch, source, onPreview, commandPort, demoCommands }: WorkspaceProps) {
  const [reportOpen, setReportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [playbooksOpen, setPlaybooksOpen] = useState(false);
  const [benchmarksOpen, setBenchmarksOpen] = useState(false);
  const visibleCampaigns = filterCampaignHistory(source.campaigns, state.historyFilter);
  return (
    <section
      className="campaign-history campaign-ui"
      aria-label="Campaign History"
    >
      <div className="campaign-section-heading">
        <div>
          <p className="campaign-eyebrow">Office / Campaigns</p>
          <h1>Campaign History</h1>
          <p>Discovery ends here. Remediation continues in linked Incidents.</p>
        </div>
        <span className="campaign-demo-tag">
          <FlaskConical size={13} />
          {state.demoEnabled ? 'Demo records' : 'No backend connected'}
        </span>
      </div>
      <div className="campaign-history-filters" role="group" aria-label="Campaign History filters">
        <CampaignContextTools onReport={() => setReportOpen(true)} onSettings={() => setSettingsOpen(true)} onPlaybooks={() => setPlaybooksOpen(true)} onBenchmarks={() => setBenchmarksOpen(true)} />
        <label>Source<select value={state.historyFilter.source} onChange={(event) => {
          const value = (['All', 'Audit', 'Advisory', 'Runtime'] as const).find((item) => item === event.target.value);
          if (value) dispatch({ type: 'filter-history', filter: { source: value } });
        }}>{['All', 'Audit', 'Advisory', 'Runtime'].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        <label>Outcome<select value={state.historyFilter.outcome} onChange={(event) => {
          const value = HISTORY_OUTCOMES.find((item) => item === event.target.value);
          if (value) dispatch({ type: 'filter-history', filter: { outcome: value } });
        }}>{HISTORY_OUTCOMES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        <span className="campaign-muted">{source.status === 'ready' || source.status === 'empty' || source.campaigns.length > 0 ? `${visibleCampaigns.length} of ${source.campaigns.length} retained demo records` : 'Record counts unavailable'}</span>
      </div>
      {source.status !== 'ready' && <CampaignSourceState snapshot={source} onPreview={onPreview} />}
      {source.campaigns.length > 0 && visibleCampaigns.length === 0 && <div className="campaign-empty" role="status"><h2>No records match these filters</h2><Button size="xs" onClick={() => dispatch({ type: 'filter-history', filter: { source: 'All', outcome: 'All' } })}>Clear History filters</Button></div>}
      {visibleCampaigns.length > 0 && (
        <div className="campaign-history-list">
          {visibleCampaigns.map((campaign) => (
            <button
              className="campaign-history-row"
              key={campaign.id}
              onClick={() =>
                dispatch({ type: 'select-campaign', campaignId: campaign.id })
              }
            >
              <span>
                <span className="campaign-history-title">{campaign.title}</span>
                <span className="campaign-muted">
                  {campaign.target} · {campaign.source}
                </span>
              </span>
              <span>
                <span
                  className={cn(
                    'campaign-state',
                    campaign.status === 'Running' && 'is-running',
                  )}
                >
                  {campaign.status}
                </span>
                <span className="campaign-muted">{campaign.source === 'Advisory' ? describeAdvisory(projectCampaign(campaign, null), campaign.tier).label : campaign.outcome}</span>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      )}
      <MissedBugReporter open={reportOpen} onClose={() => setReportOpen(false)} source={source} replay={state.cursor !== null} port={commandPort} demoControls={demoCommands} />
      <TargetSecuritySettings open={settingsOpen} onClose={() => setSettingsOpen(false)} source={source} replay={state.cursor !== null} port={commandPort} demoControls={demoCommands} />
      <BenchmarkReportViewer open={benchmarksOpen} onClose={() => setBenchmarksOpen(false)} />
      <PlaybookManager open={playbooksOpen} onClose={() => setPlaybooksOpen(false)} source={source} replay={state.cursor !== null} port={commandPort} demoControls={demoCommands} />
    </section>
  );
}

export function CampaignWorkspace({ state, dispatch, source, navigationContext, onNavigate, commandPort, demoCommands }: WorkspaceProps) {
  const campaign = source.campaigns.find((item) => item.id === state.campaignId);
  if (!campaign) {
    return (
      <section className="campaign-ui campaign-history" aria-label="Campaign detail">
        {source.status !== 'ready' ? <CampaignSourceState snapshot={source} /> : (
          <div className="campaign-empty" role="status">
            <h2>Selected campaign unavailable</h2>
            <p>The source does not contain this campaign. Choose another record from Campaign History.</p>
          </div>
        )}
        <Button variant="secondary" onClick={() => dispatch({ type: 'navigate', view: 'history' })}>Open Campaign History</Button>
      </section>
    );
  }
  return <CampaignDetail key={campaign.id} campaign={campaign} state={state} dispatch={dispatch} source={source} navigationContext={navigationContext} onNavigate={onNavigate} commandPort={commandPort} demoCommands={demoCommands} />;
}

function CampaignDetail({ campaign, state, dispatch, source, navigationContext, onNavigate, commandPort, demoCommands }: WorkspaceProps & { campaign: CampaignRecord }) {
  const [reportOpen, setReportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [playbooksOpen, setPlaybooksOpen] = useState(false);
  const [benchmarksOpen, setBenchmarksOpen] = useState(false);
  const [threadEventId, setThreadEventId] = useState<string | null>(null);
  const [replayClock] = useState(createCampaignReplayClock);
  const snapshot = useMemo(() => projectCampaign(campaign, state.cursor), [campaign, state.cursor]);
  const latestRecord = campaign.events.at(-1);
  useEffect(() => {
    if (source.status !== 'ready' || !latestRecord) return;
    dispatch({ type: 'observe-record', campaignId: campaign.id, recordId: latestRecord.id, focus: state.followLive ? latestRecordedActivityFocus(snapshot) : null });
  }, [campaign.id, latestRecord, source.status, state.followLive, snapshot, dispatch]);
  const focus = deriveCampaignFocus(snapshot, state);
  const advisoryResult = describeAdvisory(snapshot, campaign.tier);
  const readOnlyReplay = state.cursor !== null || state.view === 'replay';
  const hasAdvisory = Boolean(snapshot.advisory || campaign.source === 'Advisory');
  const communication = snapshot.events.filter((event) => eventMatchesFocus(event, focus));
  const focusEntity = (kind: CampaignFocusKind, id: string) => {
    switch (kind) {
      case 'session': dispatch({ type: 'focus-session', sessionId: id }); break;
      case 'candidate': dispatch({ type: 'focus-candidate', candidateId: id }); break;
      case 'observation': dispatch({ type: 'focus-observation', observationId: id }); break;
      case 'task': dispatch({ type: 'focus-task', taskId: id }); break;
      case 'evidence': dispatch({ type: 'focus-evidence', evidenceId: id }); break;
      case 'artifact': dispatch({ type: 'focus-artifact', artifactId: id }); break;
    }
  };
  const selectedEvent = campaign.events[snapshot.sequence] ?? campaign.events[0];
  const seek = (cursor: number) => {
    replayClock.pause();
    dispatch({ type: 'seek', cursor, eventCount: campaign.events.length });
  };
  return (
    <section
      className="campaign-ui campaign-workspace"
      aria-label="Demo campaign workspace"
    >
      <div className="campaign-demo-notice">
        <FlaskConical size={14} />
        <span>
          <strong>Demo workspace</strong> — synthetic data, no live requests or
          backend actions.
        </span>
      </div>
      {source.status !== 'ready' && <CampaignSourceState snapshot={source} />}
      <header className="campaign-header">
        <div className="campaign-title-group">
          <p className="campaign-eyebrow">
            {campaign.source} campaign <span>/</span> {campaign.target}
          </p>
          <h1>{campaign.title}</h1>
          <p>
            {state.cursor !== null
              ? 'Recorded demo snapshot'
              : campaign.source === 'Advisory' ? advisoryResult.label : campaign.outcome}
          </p>
        </div>
        <div className="campaign-selector">
          <label htmlFor="campaign-select">Campaign</label>
          <select
            id="campaign-select"
            value={campaign.id}
            onChange={(event) =>
              dispatch({
                type: 'select-campaign',
                campaignId: event.target.value,
              })
            }
          >
            {source.campaigns.map((item) => (
              <option key={item.id} value={item.id}>
                {item.target} · {item.status}
              </option>
            ))}
          </select>
        </div>
      </header>
      <div className="campaign-summary">
        <span
          className={cn(
            'campaign-state',
            campaign.status === 'Running' && 'is-running',
          )}
        >
          <Radio size={13} />
          {state.cursor !== null ? 'Replay' : `${campaign.status} · demo`}
        </span>
        <span>
          <strong>{snapshot.activeSessions.length}</strong> active sessions
        </span>
        <span>
          <strong>{snapshot.events.length}</strong> recorded events
        </span>
        <span>
          <strong>{snapshot.candidates.length}</strong> candidates
        </span>
        <span>
          <strong>{snapshot.confirmedCandidates.length}</strong> recorded confirmations
        </span>
        <span className="campaign-budget">
          Budget <span>Unavailable</span>
        </span>
      </div>
      <div className="campaign-view-bar">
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
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>
        <div className="campaign-view-actions">
          <Button size="xs" variant={state.followLive ? 'primary' : 'secondary'} aria-pressed={state.followLive} disabled={!state.followLive && source.status !== 'ready'} title="Local observation focus only; never an execution command" onClick={() => { replayClock.pause(); dispatch({ type: 'follow-live', enabled: !state.followLive }); }}>{state.followLive ? 'Following Live focus' : 'Follow Live focus'}</Button>
          <CampaignContextTools onReport={() => setReportOpen(true)} onSettings={() => setSettingsOpen(true)} onPlaybooks={() => setPlaybooksOpen(true)} onBenchmarks={() => setBenchmarksOpen(true)} />
          <CoverageSummary snapshot={snapshot} onInspect={() => dispatch({ type: 'inspect-coverage', open: true })} />
          <span className="campaign-read-only">
            {state.cursor !== null ? 'Replay · read-only' : 'Demo · simulation only'}
          </span>
        </div>
      </div>
      {state.focusLockRecordId && state.latestRecordId !== state.focusLockRecordId && !state.followLive && <p className="campaign-focus-activity" role="status">New activity available; your view/focus stays locked. Follow Live focus is an explicit opt-in.</p>}
      <div className="campaign-content-grid">
        <div
          id="campaign-view-panel"
          role="tabpanel"
          aria-labelledby={`campaign-tab-${state.view}`}
          className="campaign-main-panel"
        >
          <div className="campaign-panel-heading">
            <h2>{VIEWS.find((view) => view.id === state.view)?.label}</h2>
            {state.view === 'swarm' ? (
              <CompletedAgents snapshot={snapshot} open={state.expandedGroups.includes('completed-agents')} onToggle={() => dispatch({ type: 'toggle-group', groupId: 'completed-agents' })} onFocus={(sessionId) => dispatch({ type: 'focus-session', sessionId })} />
            ) : <span>Illustrative preview</span>}
          </div>
          {state.view === 'swarm' && (
            <>
              <SessionGraph
                campaign={campaign}
                state={state}
                dispatch={dispatch}
              />
              <CampaignBlackboard snapshot={snapshot} selectedId={state.focusedObservationId} relatedIds={focus?.observationIds ?? []} onInspect={(observationId) => dispatch({ type: 'focus-observation', observationId })} />
            </>
          )}
          {state.view === 'execution' && (
            <CampaignExecution campaign={campaign} snapshot={snapshot} candidateId={state.focusedCandidateId} taskId={state.focusedTaskId} relatedTaskIds={focus?.taskIds ?? []} relatedCandidateIds={focus?.candidateIds ?? []} hasFocus={focus !== null} expanded={state.expandedGroups.includes('execution-scope')} onToggleExpanded={() => dispatch({ type: 'toggle-group', groupId: 'execution-scope' })} />
          )}
          {state.view === 'evidence' && (
            <div className="campaign-detail-view campaign-evidence-view">
              <CampaignLinks campaign={campaign} sequence={snapshot.sequence} context={navigationContext} onNavigate={onNavigate} />
              {hasAdvisory && <div className="campaign-assessment-grid"><div>
                <AdvisoryChain assessment={snapshot.advisory} evidence={snapshot.evidence} onFocusEvidence={(evidenceId) => dispatch({ type: 'focus-evidence', evidenceId })} />
                <AdvisoryResultSummary result={advisoryResult} onFocusCandidate={(candidateId) => dispatch({ type: 'focus-candidate', candidateId })} />
              </div><ImpactPanel assessment={snapshot.impact} evidence={snapshot.evidence} onFocusEvidence={(evidenceId) => dispatch({ type: 'focus-evidence', evidenceId })} /></div>}
            <CandidateEvidence
              snapshot={snapshot}
              selectedId={state.focusedCandidateId}
              onSelect={(candidateId) => dispatch({ type: 'focus-candidate', candidateId })}
              relatedCandidateIds={focus?.candidateIds ?? []}
              onFocusEvidence={(evidenceId) => dispatch({ type: 'focus-evidence', evidenceId })}
              tier={campaign.tier}
              feedback={{ scope: feedbackScope(campaign, readOnlyReplay), replay: readOnlyReplay, port: commandPort, demoControls: demoCommands }}
              expandedGroups={state.expandedGroups}
              onToggleGroup={(groupId) => dispatch({ type: 'toggle-group', groupId })}
            />
              <RemediationBranches snapshot={snapshot} onFocusCandidate={(candidateId) => dispatch({ type: 'focus-candidate', candidateId })} onFocusSession={(sessionId) => dispatch({ type: 'focus-session', sessionId })} onFocusArtifact={(artifactId) => dispatch({ type: 'focus-artifact', artifactId })} linkedIncidentIds={resolveCampaignLinks(campaign, snapshot.sequence, navigationContext).incidentIds} expandedGroups={state.expandedGroups} onToggleGroup={(groupId) => dispatch({ type: 'toggle-group', groupId })} />
              {!hasAdvisory && <ImpactPanel assessment={snapshot.impact} evidence={snapshot.evidence} onFocusEvidence={(evidenceId) => dispatch({ type: 'focus-evidence', evidenceId })} />}
            </div>
          )}
          {state.view === 'replay' && (
            <div className="campaign-detail-view">
              <div className="campaign-detail-kicker">
                <History size={18} />
                Recorded events
              </div>
              <h3>Inspect a moment. Leave execution alone.</h3>
              <p>
                Select an event to reconstruct this sample session graph and
                evidence state. Switching perspectives keeps the same cursor.
              </p>
              <div className="campaign-replay-events">
                {campaign.events.map((event, index) => (
                  <button
                    key={event.id}
                    aria-pressed={state.cursor === index}
                    onClick={() => seek(index)}
                  >
                    <span>{event.time}</span>
                    <strong>{event.title}</strong>
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <aside
          className="campaign-communication"
          aria-label="Agent communication"
        >
          {state.inspector === 'artifact' ? (
            <RemediationArtifactInspector artifactId={state.focusedArtifactId} snapshot={snapshot} onClose={() => dispatch({ type: 'focus-artifact', artifactId: null })} />
          ) : state.inspector === 'steering' ? (
            <SessionSteering key={`${campaign.id}:${state.focusedSessionId}`} campaign={campaign} sessionId={state.focusedSessionId} replay={readOnlyReplay} port={commandPort} demoControls={demoCommands} onClose={() => dispatch({ type: 'inspect-steering', open: false })} />
          ) : state.inspector === 'coverage' ? (
            <CoverageInspector snapshot={snapshot} onClose={() => dispatch({ type: 'inspect-coverage', open: false })} />
          ) : state.focusedObservationId !== null ? (
            <ObservationInspector snapshot={snapshot} selectedId={state.focusedObservationId} onFocus={focusEntity} onClose={() => dispatch({ type: 'focus-observation', observationId: null })} />
          ) : <>
          <div className="campaign-panel-heading">
            <h2>
              <MessageSquare size={15} />
              Communication
            </h2>
            {focus && (
              <button
                onClick={() =>
                  dispatch({ type: 'focus-session', sessionId: null })
                }
              >
                Clear filter
              </button>
            )}
          </div>
          <CampaignFocusContext focus={focus} snapshot={snapshot} onFocus={focusEntity} />
          {focus?.kind === 'session' && focus.available && <div className="campaign-focus-actions"><Button size="xs" variant="secondary" onClick={() => dispatch({ type: 'inspect-steering', open: true })}>Session controls</Button></div>}
          <div className="campaign-feed">
            {communication.length === 0 && (
              <p className="campaign-muted">
                No recorded communication for this focus.
              </p>
            )}
            {communication.map((event) => (
              <article key={event.id}>
                <div>
                  <span>{event.actor}</span>
                  <time>{event.time}</time>
                </div>
                <strong>{event.title}</strong>
                <p>{event.detail}</p>
                <Button size="xs" variant="ghost" disabled={!recordedThread(snapshot, event.id)} onClick={() => { dispatch({ type: 'follow-live', enabled: false }); setThreadEventId(event.id); }}>Open recorded handoff thread</Button>
              </article>
            ))}
          </div>
          <div className="campaign-communication-footer">
            Recorded handoffs, not private reasoning.
            <br />
            Select a session for controls. Demo commands never affect real workers.
          </div>
          </>}
        </aside>
      </div>
      <MissedBugReporter key={campaign.id} open={reportOpen} onClose={() => setReportOpen(false)} source={source} initialTargetId={campaign.demoTargetId} replay={readOnlyReplay} port={commandPort} demoControls={demoCommands} />
      <TargetSecuritySettings key={`settings:${campaign.id}`} open={settingsOpen} onClose={() => setSettingsOpen(false)} source={source} initialTargetId={campaign.demoTargetId} replay={readOnlyReplay} port={commandPort} demoControls={demoCommands} />
      <BenchmarkReportViewer open={benchmarksOpen} onClose={() => setBenchmarksOpen(false)} />
      <PlaybookManager key={`playbooks:${campaign.id}`} open={playbooksOpen} onClose={() => setPlaybooksOpen(false)} source={source} initialTargetId={campaign.demoTargetId} replay={readOnlyReplay} port={commandPort} demoControls={demoCommands} />
      <CampaignThreadViewer key={threadEventId ?? 'closed-thread'} eventId={threadEventId} snapshot={snapshot} onClose={() => setThreadEventId(null)} />
      <footer className="campaign-timeline">
        <div className="campaign-timeline-top">
          <div>
            <GitBranch size={15} />
            <h2>Discovery timeline</h2>
            <span>Remediation is a separate lifecycle</span>
          </div>
          {state.cursor !== null && (
            <Button
              size="xs"
              onClick={() => { replayClock.pause(); dispatch({ type: 'back-to-live' }); }}
            >
              {source.status === 'ready' ? 'Back to Live' : 'Back to latest cached'} <ArrowRight size={13} />
            </Button>
          )}
        </div>
        {state.cursor !== null && (
          <p className="campaign-new-records" role="status">{Math.max(0, campaign.events.length - snapshot.sequence - 1)} newer records · replay stays at the selected event</p>
        )}
        <CampaignReplayControls clock={replayClock} campaign={campaign} snapshot={snapshot} state={state} sourceReady={source.status === 'ready' && threadEventId === null && !reportOpen && !settingsOpen && !playbooksOpen && !benchmarksOpen} dispatch={dispatch} onSeek={seek} />
        {campaign.events.length === 0 ? <p className="campaign-quiet-note">No recorded events yet. No replay or verification evidence is available.</p> : <>
        <div className="campaign-timeline-controls">
          <button
            aria-label="Previous recorded event"
            disabled={snapshot.sequence === 0}
            onClick={() => seek(snapshot.sequence - 1)}
          >
            <ArrowLeft size={15} />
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
            <ArrowRight size={15} />
          </button>
          <span className="campaign-timeline-time">{selectedEvent?.time}</span>
        </div>
        <div className="campaign-timeline-caption">
          <strong>{selectedEvent?.title}</strong>
          <span>
            {snapshot.sequence + 1} / {campaign.events.length} events ·{' '}
            {state.cursor === null ? 'Latest source snapshot' : 'Replay snapshot'}
          </span>
        </div>
        </>}
      </footer>
    </section>
  );
}
