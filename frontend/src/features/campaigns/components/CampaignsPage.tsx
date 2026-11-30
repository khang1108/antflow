import { lazy, Suspense, useMemo, useState } from 'react';
import { ArrowUpRight, FlaskConical, Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { NewSecurityAuditModal } from '@/features/watchdog/NewSecurityAuditModal';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { CAMPAIGN_STATES, campaignCoverage, campaignTimestamp, isActiveCampaign } from '../model/redTeamView';
import type { CampaignIndex, CampaignRead } from '../model/campaignReadModel';
import { useCampaignDetail, useCampaignIndex } from '../data/useCampaignRead';
import { CampaignStatusBadge, RedTeamCampaignDetail } from './RedTeamCampaignDetail';
import '../styles/red-team-workspace.css';

const CampaignPreview = lazy(() => import('./CampaignPreview').then((module) => ({ default: module.CampaignPreview })));

export function CampaignsPage() {
  const orgId = useWorkforceStore((state) => state.authSession?.organization.id ?? '');
  const principalId = useWorkforceStore((state) => state.authSession?.principal.id ?? '');
  return <CampaignsWorkspace key={`${orgId}:${principalId}`} orgId={orgId} />;
}
function CampaignsWorkspace({ orgId }: { orgId: string }) {
  const intent = useWorkforceStore((state) => state.campaignNavIntent);
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  const setRoute = useWorkforceStore((state) => state.setRoute);
  const isOrgAdmin = useWorkforceStore((state) => state.authSession?.principal.roles.includes('org_admin') ?? false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [preview, setPreview] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const index = useCampaignIndex(orgId, refreshKey);
  const target = intent?.targetId ?? '';
  const selectedId = intent?.campaignId;
  const canStartAudit = Boolean(isOrgAdmin && index.data?.targets.length && !index.error && index.data?.unavailableTargets.length === 0);
  const visible = useMemo(() => {
    const names = new Map(index.data?.targets.map((item) => [item.targetId, item.displayName]) ?? []);
    return (index.data?.campaigns ?? []).filter((campaign) => (!target || campaign.targetId === target) && (!kind || campaign.kind === kind) && (!status || campaign.status === status) && `${names.get(campaign.targetId) ?? ''} ${campaign.targetId} ${campaign.id}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => Number(isActiveCampaign(b)) - Number(isActiveCampaign(a)) || b.createdAt.localeCompare(a.createdAt));
  }, [index.data, target, kind, status, query]);
  if (preview || intent?.preview) return <Suspense fallback={<p role="status">Loading synthetic preview…</p>}><CampaignPreview onClose={() => { setPreview(false); openCampaign({}); }} /></Suspense>;
  if (selectedId) return <CampaignDetailContainer key={selectedId} orgId={orgId} campaignId={selectedId} targets={index.data?.targets ?? []} onBack={() => openCampaign(target ? { targetId: target } : {})} />;
  return <div className="rt-campaigns">
    <PageHeader title="Campaigns" subtitle="Investigations, evidence, and testing blind spots." actions={<><Button variant="secondary" onClick={() => setPreview(true)}><FlaskConical size={14} /> Synthetic preview</Button><Button variant="secondary" onClick={() => setRefreshKey((value) => value + 1)}><RefreshCw size={14} /> Refresh</Button><Button disabled={!canStartAudit} title={!isOrgAdmin ? 'org_admin required' : !canStartAudit ? 'Connect a campaign-capable backend and repository first' : undefined} onClick={() => setAuditOpen(true)}><Plus size={14} /> Start Audit</Button></>} />
    <div className="rt-filters af-island">
      <label>Search<input className="af-capsule-input" placeholder="Repository or campaign ID" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <label>Repository<select aria-label="Repository" className="af-capsule-select" value={target} onChange={(event) => openCampaign(event.target.value ? { targetId: event.target.value } : {})}><option value="">All repositories</option>{index.data?.targets.map((item) => <option key={item.targetId} value={item.targetId}>{item.displayName}</option>)}</select></label>
      <label>Source<select aria-label="Source" className="af-capsule-select" value={kind} onChange={(event) => setKind(event.target.value)}><option value="">All sources</option>{['audit', 'advisory', 'runtime'].map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Outcome<select aria-label="Outcome" className="af-capsule-select" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All states</option>{Object.entries(CAMPAIGN_STATES).map(([id, state]) => <option key={id} value={id}>{state.label}</option>)}</select></label>
    </div>
    <p className="rt-muted">Latest 20 campaigns per repository · list refreshes every 15s · {index.fetchedAt ? `Last read ${campaignTimestamp(index.fetchedAt)}` : 'No successful read yet'}. Not lifetime totals.</p>
    {index.error && <InlineAlert tone="warning">{index.error}{index.data && ' Displaying the last successful snapshot.'}</InlineAlert>}
    {index.data && index.data.unavailableTargets.length > 0 && <InlineAlert tone="warning">Campaign data unavailable for {index.data.unavailableTargets.map((item) => item.displayName).join(', ')}. These repositories are not counted as clean or empty. Retry with Refresh.</InlineAlert>}
    {index.loading ? <p role="status">Loading campaign records…</p> : index.data ? <>
      <CampaignListTable campaigns={visible} index={index.data} onOpen={(id) => openCampaign({ campaignId: id, ...(target ? { targetId: target } : {}) })} />
      {index.data.targets.length === 0 && <div className="af-island rt-empty"><h2>No repositories onboarded</h2><p>Connect a repository before starting a campaign.</p><Button variant="secondary" onClick={() => setRoute('repositories')}>Repositories <ArrowUpRight size={14} /></Button></div>}
      {index.data.targets.length > 0 && visible.length === 0 && <div className="af-island rt-empty"><h2>{index.data.unavailableTargets.length ? 'No matching records available' : 'No matching campaigns'}</h2><p>{index.data.unavailableTargets.length ? 'Some campaign endpoints could not be read. No safety conclusion can be drawn.' : 'Try different filters or start an audit. An empty list is not a clean security result.'}</p></div>}
    </> : !index.loading && <div className="af-island rt-empty"><h2>Campaign service unavailable</h2><p>No demo records are substituted. You can retry or explicitly open the synthetic preview.</p></div>}
    <NewSecurityAuditModal open={auditOpen} onClose={() => setAuditOpen(false)} onAuditCreated={() => setRefreshKey((value) => value + 1)} />
  </div>;
}

export function CampaignListTable({ campaigns, index, onOpen }: { campaigns: CampaignRead[]; index: CampaignIndex; onOpen: (id: string) => void }) {
  return <div className="af-island rt-table-scroll"><table className="rt-list-table"><caption className="sr-only">Recent campaigns in the current list window</caption><thead><tr><th>Repository / campaign</th><th>Source</th><th>Outcome</th><th>Coverage</th><th>Started / closed</th></tr></thead><tbody>{campaigns.map((campaign) => {
    const coverage = campaignCoverage(campaign);
    return <tr key={campaign.id}><td><button className="rt-open-campaign" onClick={() => onOpen(campaign.id)}>{index.targets.find((item) => item.targetId === campaign.targetId)?.displayName ?? campaign.targetId}<ArrowUpRight size={12} /></button><small>{campaign.id}</small></td><td className="rt-capitalize">{campaign.kind}</td><td><CampaignStatusBadge status={campaign.status} /></td><td>{coverage.recorded} / {coverage.generated} recorded<small>{coverage.blocked} blocked · candidate counts in detail</small></td><td>{campaignTimestamp(campaign.createdAt)}<small>{campaign.closedAt ? campaignTimestamp(campaign.closedAt) : isActiveCampaign(campaign) ? 'In progress' : 'Close time not supplied'}</small></td></tr>;
  })}</tbody></table></div>;
}
function CampaignDetailContainer({ orgId, campaignId, targets, onBack }: { orgId: string; campaignId: string; targets: CampaignIndex['targets']; onBack: () => void }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const state = useCampaignDetail(orgId, campaignId, refreshKey);
  const workers = useWorkforceStore((store) => store.workers);
  const selectWorker = useWorkforceStore((store) => store.selectWorker);
  const setRoute = useWorkforceStore((store) => store.setRoute);
  const selectIncident = useIncidentsStore((store) => store.selectIncident);
  if (!state.data) return <div className="rt-campaigns"><div className="rt-toolbar"><Button variant="secondary" onClick={onBack}>Back to Campaigns</Button><Button variant="secondary" onClick={() => setRefreshKey((value) => value + 1)}>Retry</Button></div><p role="status">{state.loading ? 'Loading campaign…' : state.error}</p></div>;
  return <RedTeamCampaignDetail detail={state.data} targets={targets} workers={workers} fetchedAt={state.fetchedAt} error={state.error} onBack={onBack} onRefresh={() => setRefreshKey((value) => value + 1)} onWorker={selectWorker} onIncident={(id) => { selectIncident(id); setRoute('incident-command'); }} onTarget={() => setRoute('repositories')} onSignals={() => setRoute('watchdog')} />;
}
