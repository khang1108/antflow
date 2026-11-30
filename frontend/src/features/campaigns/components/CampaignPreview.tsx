import { useReducer, useState, useSyncExternalStore } from 'react';
import { Button } from '@/shared/ui/Button';
import { createDemoCampaignSource } from '../data/campaignSource';
import { campaignWorkspaceReducer, INITIAL_CAMPAIGN_WORKSPACE } from '../model/campaignWorkspace';
import { CampaignWorkspace } from './CampaignWorkspace';
import { CampaignSourceSimulator } from './CampaignSourceState';
import { createRedTeamPreview } from '../data/redTeamPreview';
import { RedTeamCampaignDetail } from './RedTeamCampaignDetail';
import { CAMPAIGN_STATES } from '../model/redTeamView';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useReviewWorkspace } from '@/features/security-review/components/ReviewWorkspaceProvider';
import { PREVIEW_INCIDENT_ID, PREVIEW_TARGET_ID } from '@/features/security-review/model/reviewWorkspace';
import { useWorkforceStore } from '@/store/useWorkforceStore';

/** New-layout examples and the inherited recorded workspace are both explicitly synthetic. */
export function CampaignPreview({ onClose }: { onClose: () => void }) {
  const review = useReviewWorkspace();
  const openRepository = useWorkforceStore((state) => state.openRepository);
  const setRoute = useWorkforceStore((state) => state.setRoute);
  const [samples] = useState(() => createRedTeamPreview().map((sample) => review.state ? {
    ...sample,
    campaign: { ...sample.campaign, targetId: review.state.target.id, orgId: 'synthetic-review-workspace' },
    candidates: sample.candidates.map((candidate) => ({ ...candidate, incidentId: candidate.incidentId ? PREVIEW_INCIDENT_ID : null })),
  } : sample));
  const [selectedId, setSelectedId] = useState(samples[0]?.campaign.id ?? '');
  const [recorded, setRecorded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const selected = samples.find((sample) => sample.campaign.id === selectedId);
  if (recorded) return <RecordedCampaignPreview onClose={onClose} />;
  const explain = () => setNotice('Synthetic preview only. No real worker, Incident, request, or execution was opened.');
  return <div className="rt-campaigns">
    <div className="rt-toolbar"><strong>Synthetic preview · no backend execution</strong><select aria-label="Synthetic campaign outcome" className="af-capsule-select" value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setNotice(null); }}>{samples.map((sample) => <option key={sample.campaign.id} value={sample.campaign.id}>{CAMPAIGN_STATES[sample.campaign.status].label}</option>)}</select><Button variant="secondary" size="xs" onClick={() => { review.enable(); openRepository({ targetId: PREVIEW_TARGET_ID, synthetic: true }); }}>Engineer review workspace</Button><Button variant="secondary" size="xs" onClick={() => setRecorded(true)}>Recorded workspace demo</Button><Button variant="secondary" size="xs" onClick={onClose}>Back to real campaigns</Button></div>
    <InlineAlert tone="info">All records and verdicts below are examples. No model, sandbox, verifier, or approval was executed. These samples never enter real workspace stores.</InlineAlert>
    {notice && <InlineAlert tone="info">{notice}</InlineAlert>}
    {selected && <RedTeamCampaignDetail key={selected.campaign.id} detail={selected} targets={[{ targetId: selected.campaign.targetId, displayName: review.state?.target.name ?? 'Sample Service · Synthetic' }]} workers={[]} fetchedAt={null} error={null} synthetic onBack={onClose} onRefresh={explain} onWorker={explain} onIncident={(id) => review.state && id === PREVIEW_INCIDENT_ID ? setRoute('incident-preview') : explain()} onTarget={() => review.state ? openRepository({ targetId: PREVIEW_TARGET_ID, synthetic: true }) : explain()} onSignals={() => review.state ? setRoute('watchdog') : explain()} />}
  </div>;
}

/** The inherited synthetic workspace remains opt-in and isolated from production records. */
function RecordedCampaignPreview({ onClose }: { onClose: () => void }) {
  const [source] = useState(() => {
    const demo = createDemoCampaignSource();
    demo.enable();
    return demo;
  });
  const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const [state, dispatch] = useReducer(campaignWorkspaceReducer, {
    ...INITIAL_CAMPAIGN_WORKSPACE, demoEnabled: true, officeView: 'campaign',
    campaignId: snapshot.campaigns[0]?.id ?? '',
  });
  return <div className="rt-preview">
    <div className="rt-toolbar"><strong>Synthetic preview · no backend execution</strong><select aria-label="Demo campaign" className="af-capsule-select" value={state.campaignId} onChange={(event) => dispatch({ type: 'select-campaign', campaignId: event.target.value })}>{snapshot.campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.title} · {campaign.target}</option>)}</select><CampaignSourceSimulator snapshot={snapshot} controls={source} campaignId={state.campaignId} onExit={onClose} /><Button variant="secondary" size="xs" onClick={onClose}>Back to real campaigns</Button></div>
    <CampaignWorkspace state={state} dispatch={dispatch} source={snapshot} embeddedInOfficeNav />
  </div>;
}
