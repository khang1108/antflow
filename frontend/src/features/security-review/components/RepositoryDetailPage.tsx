import { useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { openRepoConfigModal } from '@/features/repositories/repositories.utils';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PREVIEW_TARGET_ID } from '../model/reviewWorkspace';
import { useReviewWorkspace } from './ReviewWorkspaceProvider';
import { ReviewUnavailable } from './ReviewWorkspaceBar';
import { InvariantPanel } from './InvariantPanel';
import { MissedBugsPanel } from './MissedBugsPanel';
import '../styles/review-workspace.css';

const TABS = [
  { id: 'overview', label: 'Overview' }, { id: 'graph', label: 'Code Graph' },
  { id: 'campaigns', label: 'Campaigns' }, { id: 'invariants', label: 'Invariants' },
  { id: 'missed', label: 'Missed Bugs' }, { id: 'config', label: 'Configuration' },
] as const;
type Tab = typeof TABS[number]['id'];
export function RepositoryDetailPage() {
  const intent = useWorkforceStore((state) => state.repositoryNavIntent);
  return <RepositoryDetailView key={`${intent?.targetId}:${intent?.synthetic === true}`} />;
}
function RepositoryDetailView() {
  const intent = useWorkforceStore((state) => state.repositoryNavIntent);
  const targets = useWorkforceStore((state) => state.security.targets);
  const setRoute = useWorkforceStore((state) => state.setRoute);
  const openGraph = useWorkforceStore((state) => state.openKnowledgeGraph);
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  const openRepository = useWorkforceStore((state) => state.openRepository);
  const isOrgAdmin = useWorkforceStore((state) => state.authSession?.principal.roles.includes('org_admin') ?? false);
  const review = useReviewWorkspace();
  const [tab, setTab] = useState<Tab>('overview');
  const sample = intent?.synthetic === true ? review.state?.target : null;
  const real = intent?.synthetic ? null : targets.find((target) => target.targetId === intent?.targetId);
  const targetId = sample?.id ?? real?.targetId;
  const title = sample?.name ?? real?.displayName;
  const preview = () => { review.enable(); openRepository({ targetId: PREVIEW_TARGET_ID, synthetic: true }); };
  function tabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length : event.key === 'ArrowLeft' ? (index + TABS.length - 1) % TABS.length : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : -1;
    const item = TABS[next];
    if (item) { event.preventDefault(); setTab(item.id); document.getElementById(`repo-detail-tab-${item.id}`)?.focus(); }
  }
  if (!title || !targetId) return <div className="review-ui"><Button size="sm" variant="secondary" onClick={() => setRoute('repositories')}><ArrowLeft size={14} /> Repositories</Button><ReviewUnavailable title={intent?.synthetic ? 'Review preview has ended' : 'Repository detail unavailable'} description="No unrelated repository or sample data is substituted. Return to Repositories or explicitly open the sample." /><Button variant="secondary" size="sm" onClick={preview}>Open sample repository</Button></div>;
  return <div className="review-ui">
    <Button variant="ghost" size="sm" onClick={() => setRoute('repositories')}><ArrowLeft size={14} /> Repositories</Button>
    <PageHeader title={title} subtitle={`${targetId} · ${sample ? 'Synthetic target — no Git repository attached' : real?.repoRef ?? 'Registered repository'}`} actions={<Button variant="secondary" size="sm" onClick={preview}>Open sample repository</Button>} />
    {sample && <InlineAlert tone="info">This target exists only in the review preview. Changes never affect registered repositories.</InlineAlert>}
    <section className="af-island review-target-detail">
      <div className="af-pill-tabs review-tabs" role="tablist" aria-label="Repository detail">
        {TABS.map((item, index) => <button key={item.id} id={`repo-detail-tab-${item.id}`} role="tab" aria-selected={tab === item.id} aria-controls="repo-detail-panel" tabIndex={tab === item.id ? 0 : -1} onKeyDown={(event) => tabKey(event, index)} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </div>
      <div id="repo-detail-panel" role="tabpanel" aria-labelledby={`repo-detail-tab-${tab}`} className="review-panel">
        {tab === 'overview' && <><h2>Repository overview</h2><dl className="review-metadata"><div><dt>Stack</dt><dd>{sample?.language ?? real?.language}</dd></div><div><dt>Branch</dt><dd>{sample?.branch ?? real?.baseBranch}</dd></div><div><dt>Data source</dt><dd>{sample ? 'Synthetic session memory' : 'Registered target catalog'}</dd></div></dl><p>{sample?.description ?? 'Configuration stays in Pipeline & .env. Campaigns investigate; confirmed Incidents track remediation.'}</p><div className="review-actions"><Button size="sm" variant="secondary" onClick={() => setTab('invariants')}>Business invariants</Button><Button size="sm" variant="secondary" onClick={() => setTab('missed')}>Missed bugs</Button></div></>}
        {tab === 'graph' && <><h2>Code graph</h2><p>{sample ? 'No graph extractor ran for this sample. Route examples are illustration only.' : `${real?.graphStats?.entrypoints ?? '—'} recorded entrypoints · ${real?.graphStats?.sinks ?? '—'} recorded sinks.`}</p><Button size="sm" variant="secondary" disabled={Boolean(sample)} onClick={() => openGraph({ level: 'service', targetId })}>Open Code Graph <ArrowUpRight size={14} /></Button></>}
        {tab === 'campaigns' && <><h2>Campaigns for this repository</h2><p>{sample ? 'Open the existing synthetic Campaign workspace. No real campaign starts.' : 'Campaign history is a separate investigation workspace, not part of pipeline configuration.'}</p><Button size="sm" variant="secondary" onClick={() => openCampaign(sample ? { preview: true } : { targetId })}>Open Campaigns <ArrowUpRight size={14} /></Button></>}
        {tab === 'invariants' && (sample ? <InvariantPanel /> : <><ReviewUnavailable title="Business invariants not connected" description="The FE workflow is available in an isolated sample target. No invariant is saved against this registered repository." /><Button size="sm" variant="secondary" onClick={preview}>Open sample repository</Button></>)}
        {tab === 'missed' && (sample ? <MissedBugsPanel /> : <><ReviewUnavailable title="Missed-bug reporting not connected" description="No report will be submitted for this registered target until backend integration is available." /><Button size="sm" variant="secondary" onClick={preview}>Open sample repository</Button></>)}
        {tab === 'config' && <><h2>Pipeline & environment</h2>{sample ? <><p>Read-only sample configuration. No image is built, process started, or secret retrieved.</p><pre className="review-code">{'service:\n  language: node_ts\n# Synthetic pipeline example only\n# Environment values are never shown here.'}</pre><p>Environment: configured keys unavailable. No real vault connection.</p></> : <><p>Use the existing org-admin configuration editor for pipeline YAML and secret-blind environment management.</p><Button size="sm" variant="secondary" disabled={!isOrgAdmin} title={isOrgAdmin ? undefined : 'org_admin required'} onClick={() => openRepoConfigModal(targetId)}>Open Pipeline & .env</Button></>}</>}
      </div>
    </section>
  </div>;
}
