import { useState } from 'react';
import type { CampaignSourceSnapshot, CampaignSourceStatus, DemoCampaignControls } from '../data/campaignSource';
import { VERIFICATION_SCENARIOS, type VerificationScenario } from '../data/campaignVerificationSamples';
import { Button } from '@/shared/ui/Button';
import { ADVISORY_SCENARIOS, type AdvisoryScenario } from '../model/campaignModels';
import '../styles/campaigns.css';

const SOURCE_COPY: Record<CampaignSourceStatus, { title: string; detail: string }> = {
  loading: { title: 'Loading campaign records', detail: 'Waiting for a source snapshot. No campaign outcome is available yet.' },
  empty: { title: 'No campaign records', detail: 'The source returned an empty list. This is not a security or coverage verdict.' },
  unavailable: { title: 'Campaign source unavailable', detail: 'The sample load failed. No campaign result can be inferred from a source error.' },
  disconnected: { title: 'No campaign history connected', detail: 'The campaign API is being built. Preview the workspace with clearly labeled sample data.' },
  stale: { title: 'Stale sample snapshot', detail: 'Updates are delayed. Retained records are available for inspection, not a current live state.' },
  ready: { title: 'Demo source ready', detail: 'Source-local sample records only. No backend stream is connected.' },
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
  campaignId,
  onExit,
}: {
  snapshot: CampaignSourceSnapshot;
  controls: DemoCampaignControls;
  campaignId: string;
  onExit: () => void;
}) {
  const selected = snapshot.campaigns.find((campaign) => campaign.id === campaignId);
  const [verificationScenario, setVerificationScenario] = useState<VerificationScenario>('complete');
  const [advisoryScenario, setAdvisoryScenario] = useState<AdvisoryScenario>('present_not_reachable');
  return (
    <div className="campaign-source-tools campaign-ui">
      <details>
        <summary>
          Demo source simulator
          <span>
            {snapshot.status} · {snapshot.status === 'loading' || snapshot.status === 'unavailable'
              ? 'active count unavailable'
              : `${snapshot.campaigns.filter((item) => item.status === 'Running').length} recorded active`}
          </span>
        </summary>
        <div className="campaign-source-actions">
          <label htmlFor="campaign-source-status">Source state</label>
          <select id="campaign-source-status" value={snapshot.status} onChange={(event) => controls.setScenario(event.target.value as CampaignSourceStatus)}>
            {Object.keys(SOURCE_COPY).map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
          <Button size="xs" variant="secondary" disabled={snapshot.status !== 'ready' || !selected} onClick={() => controls.appendRecord(campaignId)}>Append sample record</Button>
          <Button size="xs" variant="secondary" disabled={snapshot.status !== 'ready' || selected?.status !== 'Running'} onClick={() => controls.completeCampaign(campaignId)}>Complete selected run</Button>
          <Button size="xs" variant="secondary" disabled={snapshot.status !== 'ready'} onClick={controls.addCampaign}>Add sample run</Button>
          <label htmlFor="campaign-verification-sample">Verification sample</label>
          <select id="campaign-verification-sample" value={verificationScenario} onChange={(event) => {
            const scenario = VERIFICATION_SCENARIOS.find((item) => item === event.target.value);
            if (scenario) setVerificationScenario(scenario);
          }}>
            {VERIFICATION_SCENARIOS.map((scenario) => <option key={scenario} value={scenario}>{scenario}</option>)}
          </select>
          <Button size="xs" variant="secondary" disabled={snapshot.status !== 'ready'} onClick={() => controls.addVerificationSample(verificationScenario)}>Add verification sample</Button>
          <label htmlFor="campaign-advisory-sample">Advisory sample</label>
          <select id="campaign-advisory-sample" value={advisoryScenario} onChange={(event) => {
            const scenario = ADVISORY_SCENARIOS.find((item) => item === event.target.value);
            if (scenario) setAdvisoryScenario(scenario);
          }}>{ADVISORY_SCENARIOS.map((scenario) => <option key={scenario} value={scenario}>{scenario}</option>)}</select>
          <Button size="xs" variant="secondary" disabled={snapshot.status !== 'ready'} onClick={() => controls.addAdvisorySample(advisoryScenario)}>Add advisory sample</Button>
          <Button size="xs" variant="secondary" disabled={snapshot.status !== 'ready'} onClick={() => controls.addRemediationSample()}>Add two-branch remediation demo</Button>
          <Button size="xs" variant="secondary" disabled={snapshot.status !== 'ready'} onClick={() => controls.addLifecycleSample()}>Add approval & staging lifecycle demo</Button>
          <span>Manual local simulation, not agent steering or reconnect.</span>
        </div>
      </details>
      <button className="campaign-source-exit" onClick={onExit}>Exit demo</button>
    </div>
  );
}
