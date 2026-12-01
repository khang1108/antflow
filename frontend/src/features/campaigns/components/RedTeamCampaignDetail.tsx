import { useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowUpRight, RefreshCw } from 'lucide-react';
import type { DigitalWorker } from '@domain/index';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { Avatar } from '@/shared/ui/Avatar';
import type { CampaignCandidate, CampaignDetailRead, CampaignEntry, CampaignTargetRead, CampaignStatus } from '../model/campaignReadModel';
import { AGENT_CATALOG, CAMPAIGN_STATES, CELL_LABELS, PLAYBOOK_LABELS, campaignAgents, campaignCoverage, campaignPrincipals, campaignTimestamp, parseAgentDigest, recordedAgentName } from '../model/redTeamView';

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const state = CAMPAIGN_STATES[status];
  return <span className="rt-status" data-tone={state.tone}>{state.label}</span>;
}
const TABS = [
  { id: 'summary', label: 'Summary' }, { id: 'agents', label: 'Agents' },
  { id: 'coverage', label: 'Coverage' }, { id: 'evidence', label: 'Findings & Evidence' },
] as const;
type DetailTab = typeof TABS[number]['id'];
interface Props {
  detail: CampaignDetailRead;
  targets: CampaignTargetRead[];
  workers: DigitalWorker[];
  fetchedAt: string | null;
  error: string | null;
  initialTab?: DetailTab;
  synthetic?: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onWorker: (id: string) => void;
  onIncident: (id: string) => void;
  onTarget: (id: string) => void;
  onSignals: () => void;
}

export function RedTeamCampaignDetail({ detail, targets, workers, fetchedAt, error, initialTab = 'summary', synthetic = false, onBack, onRefresh, onWorker, onIncident, onTarget, onSignals }: Props) {
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [agent, setAgent] = useState('');
  const { campaign, candidates, entries } = detail;
  const coverage = campaignCoverage(campaign);
  const agents = campaignAgents(detail);
  const confirmed = candidates.filter((candidate) => candidate.status === 'confirmed');
  const targetName = targets.find((target) => target.targetId === campaign.targetId)?.displayName ?? campaign.targetId;
  const tabCounts: Partial<Record<DetailTab, string>> = {
    agents: String(agents.length),
    coverage: `${coverage.recorded}/${coverage.generated}`,
    evidence: String(candidates.length),
  };
  function tabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length : event.key === 'ArrowLeft' ? (index + TABS.length - 1) % TABS.length : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : -1;
    const selected = TABS[next];
    if (selected) { event.preventDefault(); setTab(selected.id); document.getElementById(`rt-tab-${selected.id}`)?.focus(); }
  }
  return (
    <div className="rt-campaigns">
      {error && <InlineAlert tone="warning">{error}</InlineAlert>}
      <header className="af-island rt-header">
        <div className="rt-header-top">
          {!synthetic && <Button variant="ghost" size="xs" onClick={onBack}><ArrowLeft size={14} /> Campaigns</Button>}
          <span className="rt-muted">{synthetic ? 'Synthetic · not connected' : `${error ? 'Last snapshot' : 'Polled'} · ${campaignTimestamp(fetchedAt)}`}</span>
          <Button variant="secondary" size="xs" onClick={onRefresh}><RefreshCw size={13} /> Refresh</Button>
        </div>
        <div className="rt-heading"><div><p className="rt-eyebrow">{campaign.kind} campaign · {campaign.id}</p><h1>{targetName}</h1></div><CampaignStatusBadge status={campaign.status} /></div>
        <p>{CAMPAIGN_STATES[campaign.status].explanation}</p>
        <div className="rt-kpi-grid">
          <div className="rt-kpi" data-tone={confirmed.length > 0 ? 'danger' : 'neutral'}><span>Confirmed findings</span><strong>{confirmed.length}</strong></div>
          <div className="rt-kpi" data-tone={candidates.length > 0 ? 'warning' : 'neutral'}><span>Candidates</span><strong>{candidates.length}</strong></div>
          <div className="rt-kpi"><span>Coverage</span><strong>{coverage.recorded} / {coverage.generated}</strong></div>
          <div className="rt-kpi rt-budget"><span>Step budget</span><strong>{campaign.budgetStepsUsed} / {campaign.budgetStepsMax}</strong><meter aria-label="Step budget used" min={0} max={campaign.budgetStepsMax} value={Math.min(campaign.budgetStepsUsed, campaign.budgetStepsMax)} /></div>
        </div>
        <div className="rt-links">
          <Button variant="ghost" size="xs" onClick={() => onTarget(campaign.targetId)}>Repository <ArrowUpRight size={12} /></Button>
          <Button variant="ghost" size="xs" onClick={onSignals}>Signal Sources <ArrowUpRight size={12} /></Button>
          <span className="rt-muted">Started {campaignTimestamp(campaign.createdAt)} · Closed {campaignTimestamp(campaign.closedAt)}</span>
        </div>
      </header>
      <div className="rt-detail-layout">
        <section className="af-island rt-workbench" aria-label="Campaign investigation">
          <div className="af-pill-tabs rt-tabs" role="tablist" aria-label="Campaign detail">
            {TABS.map((item, index) => <button key={item.id} id={`rt-tab-${item.id}`} role="tab" aria-selected={tab === item.id} aria-controls="rt-detail-panel" tabIndex={tab === item.id ? 0 : -1} onKeyDown={(event) => tabKey(event, index)} onClick={() => setTab(item.id)}>{item.label}{tabCounts[item.id] !== undefined && <span className="rt-tab-count">{tabCounts[item.id]}</span>}</button>)}
          </div>
          <div id="rt-detail-panel" role="tabpanel" aria-labelledby={`rt-tab-${tab}`} className="rt-panel">
            {tab === 'summary' && <>
              <h2>Investigation at a glance</h2>
              <p>{coverage.recorded} of {coverage.generated} generated cells recorded · {coverage.blocked} blocked.</p>
              <div className="rt-summary-pair">
                <section><h3>Playbooks</h3>{campaign.playbookRuns.length ? campaign.playbookRuns.map((run) => <div className="rt-summary-row" key={run.playbookId}><span>{PLAYBOOK_LABELS[run.playbookId] ?? run.playbookId}</span><span>{run.status}</span></div>) : <p>No playbook inventory supplied.</p>}<Button size="xs" variant="ghost" onClick={() => setTab('coverage')}>Inspect coverage →</Button></section>
                <section><h3>Independent judgment</h3><p>{confirmed.length} confirmed · {candidates.filter((candidate) => candidate.status === 'submitted' || candidate.status === 'needs_more_evidence').length} awaiting judgment or evidence.</p><Button size="xs" variant="ghost" onClick={() => setTab('evidence')}>Inspect candidates →</Button></section>
              </div>
              <h3>Latest recorded activity</h3>{entries.length ? <Entry entry={[...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]!} /> : <p>No activity recorded yet.</p>}
              <h3>Test identities</h3>{campaignPrincipals(entries).length ? <div className="rt-principals">{campaignPrincipals(entries).map((principal) => <code key={principal}>{principal}</code>)}</div> : <p>No test-principal placeholders recorded. This does not prove that identities were unavailable.</p>}
              <h3>Hypotheses</h3>{entries.some((entry) => entry.kind === 'hypothesis') ? entries.filter((entry) => entry.kind === 'hypothesis').map((entry) => <Entry key={entry.id} entry={entry} />) : <p>No hypotheses recorded.</p>}
              <h3>Scope report & blind spots</h3>{entries.some((entry) => entry.body.startsWith('Scope report')) ? entries.filter((entry) => entry.body.startsWith('Scope report')).map((entry) => <Entry key={entry.id} entry={entry} expanded />) : <p>Scope report not supplied yet. Untested entrypoints cannot be counted from the available API.</p>}
            </>}
            {tab === 'agents' && <>
              <h2>Recorded agents</h2><p>The API provides notes and completed-run digests, not a live spawn tree. Ownership below comes from the agent definition catalog, not a recorded runtime worker ID.</p>
              {!agents.length && <p>No agent observations recorded yet.</p>}
              <div className="rt-agent-list">{agents.map((item) => {
                const digest = item.digests.at(-1);
                const parsed = digest ? parseAgentDigest(digest) : null;
                const matches = workers.filter((worker) => worker.orgId === campaign.orgId && worker.role === item.definition?.owner);
                const owner = matches.length === 1 ? matches[0] : undefined;
                return <article key={item.name} className="rt-agent-card" data-selected={agent === item.name}>
                  <div className="rt-summary-row"><strong>{item.name}</strong><button className="rt-text-button" onClick={() => setAgent(agent === item.name ? '' : item.name)}>{agent === item.name ? 'Clear activity filter' : 'Filter activity'}</button></div>
                  <p>{item.definition?.task ?? 'Agent definition unavailable.'}</p>
                  <div className="rt-links">{owner && <Avatar initials={owner.initials} src={owner.avatarUrl} color={owner.accentColor} size="xs" />}<span>Definition owner: {item.definition?.owner ?? 'Unknown'}</span>{owner && <Button size="xs" variant="ghost" onClick={() => onWorker(owner.id)}>Worker profile ↗</Button>}</div>
                  <p className="rt-muted">{parsed ? `Last recorded run · ${parsed.model} · ${parsed.steps} steps · ${parsed.inputTokens} input / ${parsed.outputTokens} output tokens · stopped: ${parsed.stopReason}` : 'Run metrics and current execution state unavailable.'}</p>
                  {item.entries.at(-1) && <Entry entry={item.entries.at(-1)!} />}
                  {item.digests.length > 1 && <details><summary>{item.digests.length} recorded run digests</summary>{item.digests.map((entry) => <Entry key={entry.id} entry={entry} />)}</details>}
                </article>;
              })}</div>
            </>}
            {tab === 'coverage' && <CampaignCoverageTable detail={detail} />}
            {tab === 'evidence' && <><h2>Findings & Evidence</h2><p>AI proposes candidates; the Arbiter records the verdict. A candidate is not an incident until confirmation.</p>{!candidates.length && <p>No candidates recorded. Check coverage before drawing a safety conclusion.</p>}{candidates.map((candidate) => <CampaignCandidateCard key={candidate.id} candidate={candidate} onIncident={onIncident} />)}</>}
          </div>
        </section>
        <CampaignActivity entries={entries} agent={agent} onAgent={setAgent} />
      </div>
    </div>
  );
}

function Entry({ entry, expanded = false }: { entry: CampaignEntry; expanded?: boolean }) {
  return <details className="rt-entry" open={expanded || undefined}>
    <summary><span>{recordedAgentName(entry)} · {entry.kind}</span><time dateTime={entry.createdAt}>{campaignTimestamp(entry.createdAt)}</time><span className="rt-entry-preview">{entry.body.split('\n')[0]}</span></summary>
    <pre>{entry.body}</pre>
  </details>;
}

function CampaignActivity({ entries, agent, onAgent }: { entries: CampaignEntry[]; agent: string; onAgent: (value: string) => void }) {
  const [kind, setKind] = useState('');
  const names = [...new Set(entries.map(recordedAgentName))].sort();
  const visible = entries.filter((entry) => (!agent || recordedAgentName(entry) === agent) && (!kind || entry.kind === kind)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return <aside className="af-island rt-activity" aria-label="Campaign activity">
    <h2>Activity & Blackboard</h2>
    <div className="rt-activity-filters">
      <label>Agent<select aria-label="Agent" className="af-capsule-select" value={agent} onChange={(event) => onAgent(event.target.value)}><option value="">All agents</option>{names.map((name) => <option key={name}>{name}</option>)}</select></label>
      <label>Entry type<select aria-label="Entry type" className="af-capsule-select" value={kind} onChange={(event) => setKind(event.target.value)}><option value="">All types</option>{['note', 'hypothesis', 'probe_result', 'hint', 'escalation'].map((name) => <option key={name}>{name}</option>)}</select></label>
    </div>
    <div className="rt-activity-feed">{visible.length ? visible.map((entry) => <Entry key={entry.id} entry={entry} />) : <p>No matching activity.</p>}</div>
  </aside>;
}

export function CampaignCoverageTable({ detail }: { detail: CampaignDetailRead }) {
  const coverage = campaignCoverage(detail.campaign);
  return <><h2>Test coverage</h2><p>{coverage.recorded} / {coverage.generated} cells have recorded outcomes · {coverage.negative} negative · {coverage.blocked} blocked · {coverage.notApplicable} not applicable · {coverage.candidates} candidate submissions.</p><p className="rt-muted">Blocked tests prevent a clean result. Recorded / generated is not a security score.</p>
    {!detail.campaign.playbookRuns.length && <p>No playbook inventory supplied.</p>}
    {detail.campaign.playbookRuns.map((run) => <details className="rt-playbook" key={run.playbookId}>
      <summary><strong>{PLAYBOOK_LABELS[run.playbookId] ?? run.playbookId}</strong><span>{run.playbookId} · v{run.playbookVersion} · {run.status}</span><span>{run.cellResults.length} / {run.cellsGenerated} outcomes</span></summary>
      <div className="rt-table-scroll"><table><caption className="sr-only">{run.playbookId} cell evidence</caption><thead><tr><th>Cell</th><th>Outcome</th><th>Agent</th><th>Evidence</th></tr></thead><tbody>{run.cellResults.map((cell) => <tr key={cell.cellId}><td>{cell.cellId}</td><td><span className="rt-status" data-tone={cell.outcome === 'blocked' ? 'warning' : 'neutral'}>{CELL_LABELS[cell.outcome]}</span></td><td>{cell.agent}</td><td>{cell.evidence}{cell.candidateId && <span className="rt-muted"> · Candidate {cell.candidateId}</span>}</td></tr>)}</tbody></table></div>
      {!run.cellResults.length && <p>No cell evidence recorded.</p>}
      {run.cellsGenerated > run.cellResults.length && <p>{run.cellsGenerated - run.cellResults.length} generated cells have no recorded outcome.</p>}
    </details>)}
  </>;
}

export function CampaignCandidateCard({ candidate, onIncident }: { candidate: CampaignCandidate; onIncident: (id: string) => void }) {
  const status = candidate.status === 'confirmed' ? 'Recorded confirmation' : candidate.status === 'needs_more_evidence' ? 'Needs more evidence' : candidate.status === 'rejected' ? 'Rejected' : 'Awaiting judgment';
  return <article className="rt-candidate">
    <div className="rt-summary-row"><h3>{candidate.title}</h3><span className="rt-status" data-tone={candidate.status === 'confirmed' ? 'danger' : candidate.status === 'submitted' || candidate.status === 'needs_more_evidence' ? 'warning' : 'neutral'}>{status}</span></div>
    <p>{candidate.vulnClass} · Reported severity: {candidate.severity} · {candidate.playbookId}</p><p>Submitted by {candidate.submittedByAgent} · {campaignTimestamp(candidate.submittedAt)}</p>
    {candidate.confidence === 'lower' && <p className="rt-status" data-tone="warning">Lower confidence · Red-authored oracle</p>}
    {candidate.rejectionReason && <p>Arbiter reason: {candidate.rejectionReason}</p>}
    <h4>Proof requirements</h4><p>The campaign API does not supply per-run oracle results. The controls below are submitted definitions, not evidence that each control passed or was independently derived.</p>
    <div className="rt-table-scroll"><table><caption className="sr-only">Candidate proof requirements and available evidence</caption><thead><tr><th>Check</th><th>Required oracle result</th><th>Recorded execution</th></tr></thead><tbody><tr><td>Clean baseline</td><td>No violation</td><td>Not supplied</td></tr><tr><td>Exploit</td><td>Violation detected</td><td>Not supplied</td></tr>{candidate.controls.map((control) => <tr key={control.id}><td>{control.description}<small>{control.derivation}</small></td><td>No violation</td><td>Not supplied</td></tr>)}</tbody></table></div>
    {candidate.status === 'confirmed' && candidate.incidentId ? <Button variant="secondary" size="sm" onClick={() => onIncident(candidate.incidentId!)}>Open Incident <ArrowUpRight size={14} /></Button> : candidate.status === 'confirmed' ? <p>Incident link not supplied yet.</p> : null}
  </article>;
}

export function WorkerAgentCatalog({ role }: { role: string }) {
  const agents = AGENT_CATALOG.filter((agent) => agent.owner === role);
  return <section className="af-island rt-catalog" aria-label="Agents under this worker"><h2>Agents under this worker</h2><p>Definition catalog · not a list of active sessions. Model and IAM remain governed by the worker.</p>{agents.length ? <ul>{agents.map((agent) => <li key={agent.name}><strong>{agent.name}</strong><span>{agent.task}</span></li>)}</ul> : <p>{role === 'Arbiter' ? 'Deterministic verification; not a spawned AI agent.' : 'No spawned agent definitions listed for this worker.'}</p>}</section>;
}
