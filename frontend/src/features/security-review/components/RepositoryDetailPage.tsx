import { useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { openRepoConfigModal } from '@/features/repositories/repositories.utils';
import { BusinessInvariantsPanel } from '@/features/repositories/BusinessInvariantsPanel';
import { MissedBugsPanel } from '@/features/repositories/MissedBugsPanel';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import '../styles/review-workspace.css';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'graph', label: 'Code Graph' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'invariants', label: 'Invariants' },
  { id: 'missed', label: 'Missed Bugs' },
  { id: 'config', label: 'Configuration' },
] as const;

type Tab = (typeof TABS)[number]['id'];

export function RepositoryDetailPage() {
  const intent = useWorkforceStore((state) => state.repositoryNavIntent);
  return <RepositoryDetailView key={intent?.targetId ?? 'none'} />;
}

function RepositoryDetailView() {
  const intent = useWorkforceStore((state) => state.repositoryNavIntent);
  const targets = useWorkforceStore((state) => state.security.targets);
  const setRoute = useWorkforceStore((state) => state.setRoute);
  const openGraph = useWorkforceStore((state) => state.openKnowledgeGraph);
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  const isOrgAdmin = useWorkforceStore(
    (state) => state.authSession?.principal.roles.includes('org_admin') ?? false,
  );
  const [tab, setTab] = useState<Tab>('overview');

  const real = targets.find((target) => target.targetId === intent?.targetId);
  const targetId = real?.targetId;
  const title = real?.displayName;

  function tabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % TABS.length
        : event.key === 'ArrowLeft'
          ? (index + TABS.length - 1) % TABS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? TABS.length - 1
              : -1;
    const item = TABS[next];
    if (item) {
      event.preventDefault();
      setTab(item.id);
      document.getElementById(`repo-detail-tab-${item.id}`)?.focus();
    }
  }

  if (!title || !targetId) {
    return (
      <div className="review-ui space-y-4">
        <Button size="sm" variant="secondary" onClick={() => setRoute('repositories')}>
          <ArrowLeft size={14} /> Repositories
        </Button>
        <section className="af-island p-5">
          <h2 className="text-sm font-semibold text-zinc-100">Repository detail unavailable</h2>
          <p className="mt-1 text-xs text-zinc-400">
            Select a registered repository from Repositories to inspect its details.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="review-ui">
      <Button variant="ghost" size="sm" onClick={() => setRoute('repositories')}>
        <ArrowLeft size={14} /> Repositories
      </Button>
      <PageHeader
        title={title}
        subtitle={`${targetId} · ${real.repoRef ?? 'Registered repository'}`}
      />
      <section className="af-island review-target-detail">
        <div className="af-pill-tabs review-tabs" role="tablist" aria-label="Repository detail">
          {TABS.map((item, index) => (
            <button
              key={item.id}
              id={`repo-detail-tab-${item.id}`}
              role="tab"
              aria-selected={tab === item.id}
              aria-controls="repo-detail-panel"
              tabIndex={tab === item.id ? 0 : -1}
              onKeyDown={(event) => tabKey(event, index)}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div
          id="repo-detail-panel"
          role="tabpanel"
          aria-labelledby={`repo-detail-tab-${tab}`}
          className="review-panel"
        >
          {tab === 'overview' && (
            <>
              <h2>Repository overview</h2>
              <dl className="review-metadata">
                <div>
                  <dt>Stack</dt>
                  <dd>{real.language}</dd>
                </div>
                <div>
                  <dt>Branch</dt>
                  <dd>{real.baseBranch}</dd>
                </div>
                <div>
                  <dt>Data source</dt>
                  <dd>Registered target catalog</dd>
                </div>
              </dl>
              <p>
                Configuration stays in Pipeline &amp; .env. Campaigns investigate; confirmed Incidents
                track remediation.
              </p>
              <div className="review-actions">
                <Button size="sm" variant="secondary" onClick={() => setTab('invariants')}>
                  Business invariants
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setTab('missed')}>
                  Missed bugs
                </Button>
              </div>
            </>
          )}
          {tab === 'graph' && (
            <>
              <h2>Code graph</h2>
              <p>
                {real.graphStats?.entrypoints ?? '—'} recorded entrypoints ·{' '}
                {real.graphStats?.sinks ?? '—'} recorded sinks.
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openGraph({ level: 'service', targetId })}
              >
                Open Code Graph <ArrowUpRight size={14} />
              </Button>
            </>
          )}
          {tab === 'campaigns' && (
            <>
              <h2>Campaigns for this repository</h2>
              <p>
                Campaign history is a separate investigation workspace, not part of pipeline
                configuration.
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openCampaign({ targetId })}
              >
                Open Campaigns <ArrowUpRight size={14} />
              </Button>
            </>
          )}
          {tab === 'invariants' && (
            <BusinessInvariantsPanel targetId={targetId} />
          )}
          {tab === 'missed' && (
            <MissedBugsPanel targetId={targetId} />
          )}
          {tab === 'config' && (
            <>
              <h2>Pipeline &amp; environment</h2>
              <p>
                Use the existing org-admin configuration editor for pipeline YAML and secret-blind
                environment management.
              </p>
              <Button
                size="sm"
                variant="secondary"
                disabled={!isOrgAdmin}
                title={isOrgAdmin ? undefined : 'org_admin required'}
                onClick={() => openRepoConfigModal(targetId)}
              >
                Open Pipeline &amp; .env
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
