import type { CampaignSourceSnapshot, CampaignSourceStatus, DemoCampaignControls } from '../data/campaignSource';
import { Button } from '@/shared/ui/Button';
import '../styles/campaigns.css';

const SOURCE_COPY: Record<CampaignSourceStatus, { title: string; detail: string }> = {
  loading: { title: 'Loading campaign records', detail: 'Waiting for a source snapshot. No campaign outcome is available yet.' },
  empty: { title: 'No campaign records', detail: 'The source returned an empty list.' },
  unavailable: { title: 'Campaign source unavailable', detail: 'The sample load failed.' },
  disconnected: { title: 'No campaign history connected', detail: 'Preview the workspace with sample data.' },
  stale: { title: 'Stale sample snapshot', detail: 'Updates are delayed; showing retained records.' },
  ready: { title: 'Demo source ready', detail: 'Sample records loaded.' },
};

export function CampaignSourceState({
  snapshot,
  onPreview,
}: {
  snapshot: CampaignSourceSnapshot;
  onPreview?: () => void;
}) {
  const copy = SOURCE_COPY[snapshot.status];
  const cached = snapshot.campaigns.length > 0;
  return (
    <div className={cached ? 'campaign-source-warning' : 'campaign-empty'} role="status" aria-live="polite">
      <h2>{cached && snapshot.status === 'disconnected' ? 'Disconnected · cached demo records' : copy.title}</h2>
      <p>{cached && snapshot.status === 'disconnected'
        ? 'No updates are arriving. Displaying the last sample snapshot; this is not a live connection.'
        : copy.detail}</p>
      {onPreview && <Button onClick={onPreview}>Explore demo workspace</Button>}
    </div>
  );
}

export function CampaignSourceSimulator({
  snapshot,
  controls,
  onExit,
}: {
  snapshot: CampaignSourceSnapshot;
  controls: DemoCampaignControls;
  campaignId?: string;
  onExit: () => void;
}) {
  const activeCountLabel =
    snapshot.status === 'loading' || snapshot.status === 'unavailable'
      ? 'active count unavailable'
      : `${snapshot.campaigns.filter((item) => item.status === 'Running').length} recorded active`;

  const applyPreset = (preset: string) => {
    if (!preset) return;
    if (preset === 'reset') {
      controls.enable();
      return;
    }
    if (preset === 'stale' || preset === 'disconnected' || preset === 'loading' || preset === 'empty' || preset === 'unavailable') {
      controls.setScenario(preset);
      return;
    }
    controls.setScenario('ready');
    if (preset === 'verification:complete') controls.addVerificationSample('complete');
    else if (preset === 'verification:incomplete') controls.addVerificationSample('missing-control');
    else if (preset === 'advisory:exploitable') controls.addAdvisorySample('exploitable');
    else if (preset === 'advisory:vex') controls.addAdvisorySample('present_not_reachable');
  };

  return (
    <div className="campaign-source-tools campaign-ui">
      <span className="campaign-sim-badge" title={activeCountLabel}>
        Demo · {activeCountLabel}
      </span>
      <select
        aria-label="Load demo scenario"
        className="af-capsule-select h-7 text-xs"
        defaultValue=""
        onChange={(event) => {
          applyPreset(event.target.value);
          event.target.value = '';
        }}
      >
        <option value="">Load scenario…</option>
        <option value="reset">Reset default campaigns</option>
        <option value="verification:complete">Add verified finding sample</option>
        <option value="verification:incomplete">Add incomplete evidence sample</option>
        <option value="advisory:exploitable">Add exploitable advisory sample</option>
        <option value="advisory:vex">Add VEX advisory sample</option>
        <option value="stale">Simulate stale snapshot</option>
        <option value="disconnected">Simulate disconnected</option>
      </select>
      <button type="button" className="campaign-source-exit" onClick={onExit}>Exit demo</button>
    </div>
  );
}
