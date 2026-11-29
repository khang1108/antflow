import { useEffect, useMemo, type Dispatch, type KeyboardEvent } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useReactFlow,
  useStore,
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
  Layers,
  MessageSquare,
  Network,
  Radio,
  ScanLine,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { cn } from '@/shared/lib/cn';
import type { CampaignSourceSnapshot } from './campaignSource';
import { CampaignSourceState } from './CampaignSourceState';
import {
  projectCampaign,
  type CampaignSession,
  type CampaignView,
  type CampaignWorkspaceAction,
  type CampaignWorkspaceState,
  type CampaignRecord,
} from './campaignWorkspace';
import './campaigns.css';

type SessionNode = Node<
  { session: CampaignSession; completed: boolean; focused: boolean },
  'campaignSession'
>;

function CampaignSessionNode({ data }: NodeProps<SessionNode>) {
  return (
    <div
      className={cn('campaign-session-node', data.focused && 'is-focused')}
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

function FitSessionGraph({ sessionCount }: { sessionCount: number }) {
  const { fitView } = useReactFlow();
  const width = useStore((store) => store.width);
  const height = useStore((store) => store.height);
  useEffect(() => {
    if (width <= 0 || height <= 0) return;
    // Fit after the resized canvas and controlled nodes have committed together.
    const frame = requestAnimationFrame(() => {
      void fitView({ padding: 0.18, maxZoom: 1 });
    });
    return () => cancelAnimationFrame(frame);
  }, [fitView, width, height, sessionCount]);
  return null;
}

function SessionGraph({
  campaign,
  state,
  dispatch,
}: Pick<WorkspaceProps, 'state' | 'dispatch'> & { campaign: CampaignRecord }) {
  const snapshot = projectCampaign(campaign, state.cursor);
  const graph = useMemo(() => {
    const positions = [
      { x: 245, y: 0 },
      { x: 0, y: 90 },
      { x: 245, y: 90 },
      { x: 490, y: 90 },
      { x: 245, y: 180 },
    ];
    const nodes: SessionNode[] = snapshot.sessions.map((session, index) => ({
      id: session.id,
      type: 'campaignSession',
      ariaLabel: `${session.role}, ${session.finishedAt !== undefined && session.finishedAt <= snapshot.sequence ? 'Completed' : 'Running'}, owner ${session.owner}`,
      position: positions[index] ?? { x: 0, y: index * 140 },
      data: {
        session,
        completed:
          session.finishedAt !== undefined &&
          session.finishedAt <= snapshot.sequence,
        focused: session.id === state.focusedSessionId,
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
  }, [snapshot.sessions, snapshot.sequence, state.focusedSessionId]);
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
        <FitSessionGraph sessionCount={snapshot.sessions.length} />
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
}

export function CampaignHistory({ state, dispatch, source, onPreview }: WorkspaceProps) {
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
      {source.status !== 'ready' && <CampaignSourceState snapshot={source} onPreview={onPreview} />}
      {source.campaigns.length > 0 && (
        <div className="campaign-history-list">
          {source.campaigns.map((campaign) => (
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
                <span className="campaign-muted">{campaign.outcome}</span>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function CampaignWorkspace({ state, dispatch, source }: WorkspaceProps) {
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
  return <CampaignDetail campaign={campaign} state={state} dispatch={dispatch} source={source} />;
}

function CampaignDetail({ campaign, state, dispatch, source }: WorkspaceProps & { campaign: CampaignRecord }) {
  const snapshot = projectCampaign(campaign, state.cursor);
  const focusedSession = snapshot.sessions.find(
    (session) => session.id === state.focusedSessionId,
  );
  const communication = snapshot.events.filter(
    (event) => !focusedSession || event.sessionId === focusedSession.id,
  );
  const selectedEvent = campaign.events[snapshot.sequence] ?? campaign.events[0];
  const completedCount =
    snapshot.sessions.length - snapshot.activeSessions.length;
  const seek = (cursor: number) =>
    dispatch({ type: 'seek', cursor, eventCount: campaign.events.length });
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
              : campaign.outcome}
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
          <strong>{snapshot.candidate ? 1 : 0}</strong> candidate
        </span>
        <span>
          <strong>{snapshot.confirmed ? 1 : 0}</strong> confirmed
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
              onKeyDown={(event) => onTabKey(event, index, dispatch)}
              onClick={() => dispatch({ type: 'select-view', view: id })}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>
        <span className="campaign-read-only">
          {state.cursor !== null ? 'Replay · read-only' : 'Demo · read-only'}
        </span>
      </div>
      <div className="campaign-content-grid">
        <div
          id="campaign-view-panel"
          role="tabpanel"
          aria-labelledby={`campaign-tab-${state.view}`}
          className="campaign-main-panel"
        >
          <div className="campaign-panel-heading">
            <h2>{VIEWS.find((view) => view.id === state.view)?.label}</h2>
            <span>
              {state.view === 'swarm'
                ? `${snapshot.sessions.length} sessions · ${completedCount} completed`
                : 'Illustrative preview'}
            </span>
          </div>
          {state.view === 'swarm' && (
            <>
              <SessionGraph
                campaign={campaign}
                state={state}
                dispatch={dispatch}
              />
              <div className="campaign-blackboard">
                <div>
                  <Layers size={16} />
                  <strong>Campaign Blackboard</strong>
                </div>
                <p>
                  {snapshot.sequence >= 2 && campaign.id === 'demo-audit'
                    ? 'Route observation published by surface-mapper.'
                    : 'No observation in this snapshot.'}
                </p>
                <span>
                  {snapshot.sequence >= 3 && campaign.id === 'demo-audit'
                    ? 'Consumed by authz-prober · recorded demo handoff'
                    : 'Publish / consume only when recorded'}
                </span>
              </div>
            </>
          )}
          {state.view === 'execution' && (
            <div className="campaign-detail-view">
              <div className="campaign-detail-kicker">
                <ScanLine size={18} />
                Sandbox execution
              </div>
              <h3>Explore first. Confirm independently.</h3>
              <p>
                This preview separates the two sandbox lifecycles. Request-level
                telemetry will be connected after the backend contract is
                available.
              </p>
              <div className="campaign-instance-grid">
                <article>
                  <span className="campaign-eyebrow">Exploration</span>
                  <h4>Campaign-scoped instance</h4>
                  <p>
                    Discovery state may be reused within this campaign. Never
                    sufficient to confirm a finding.
                  </p>
                  <span className="campaign-muted">
                    Runtime telemetry unavailable
                  </span>
                </article>
                <article>
                  <span className="campaign-eyebrow">Confirmation</span>
                  <h4>Clean verifier instance</h4>
                  <p>
                    Arbiter checks the baseline, exploit and independent
                    controls after clean resets.
                  </p>
                  <span className="campaign-muted">
                    Reset provenance unavailable
                  </span>
                </article>
              </div>
              <div className="campaign-quiet-note">
                Static relationships are not request traces. No HTTP, Docker or
                LLM action runs in this demo.
              </div>
            </div>
          )}
          {state.view === 'evidence' && (
            <div className="campaign-detail-view">
              <div className="campaign-detail-kicker">
                <ShieldCheck size={18} />
                Evidence boundary
              </div>
              <h3>
                {snapshot.candidate?.title ??
                  (campaign.source === 'Advisory'
                    ? 'Advisory evidence chain'
                    : 'No candidate in this snapshot')}
              </h3>
              <p>
                {snapshot.confirmed
                  ? 'The sample verdict below illustrates independent confirmation. It is not a real finding or Incident.'
                  : 'Only an independent backend verdict can confirm a candidate. No Incident is created by this frontend preview.'}
              </p>
              {snapshot.confirmed ? (
                <div className="campaign-oracle-checks">
                  {[
                    'Clean baseline → false',
                    'After exploit → true',
                    'After each independent control → false',
                  ].map((label) => (
                    <div key={label}>
                      <Check size={15} />
                      <span>{label}</span>
                      <span>Demo</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="campaign-quiet-note">
                  {campaign.id === 'demo-vex' && snapshot.sequence === 2
                    ? 'Sample VEX: present_not_reachable · no Incident.'
                    : campaign.status === 'Failed'
                      ? 'Unverified: sandbox failure is not a safe verdict.'
                      : 'Awaiting independent confirmation in this snapshot.'}
                </div>
              )}
              <dl className="campaign-evidence-meta">
                <div>
                  <dt>Oracle hash / artifacts</dt>
                  <dd>Unavailable</dd>
                </div>
                <div>
                  <dt>Real Incident / Draft PR</dt>
                  <dd>Not created</dd>
                </div>
                <div>
                  <dt>Held-out payload</dt>
                  <dd>Not exposed</dd>
                </div>
              </dl>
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
          <div className="campaign-panel-heading">
            <h2>
              <MessageSquare size={15} />
              Communication
            </h2>
            {focusedSession && (
              <button
                onClick={() =>
                  dispatch({ type: 'focus-session', sessionId: null })
                }
              >
                Clear filter
              </button>
            )}
          </div>
          {focusedSession && (
            <div className="campaign-focus-note">
              <strong>{focusedSession.role}</strong>
              <p>{focusedSession.task}</p>
              <span>Owner: {focusedSession.owner}</span>
            </div>
          )}
          <div className="campaign-feed">
            {communication.length === 0 && (
              <p className="campaign-muted">
                No recorded communication for this session.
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
              </article>
            ))}
          </div>
          <div className="campaign-communication-footer">
            Recorded handoffs, not private reasoning.
            <br />
            Steering will connect in the engineer-workflow step.
          </div>
        </aside>
      </div>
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
              onClick={() => dispatch({ type: 'back-to-live' })}
            >
              {source.status === 'ready' ? 'Back to Live' : 'Back to latest cached'} <ArrowRight size={13} />
            </Button>
          )}
        </div>
        {state.cursor !== null && (
          <p className="campaign-new-records" role="status">{Math.max(0, campaign.events.length - snapshot.sequence - 1)} newer records · replay stays at the selected event</p>
        )}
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
