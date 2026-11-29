import { Button } from '@/shared/ui/Button';
import type { AdvisoryDisplay } from '../model/campaignAssessment';

export function AdvisoryResultSummary({ result, onFocusCandidate }: { result: AdvisoryDisplay; onFocusCandidate: (id: string) => void }) {
  return (
    <section className="campaign-quiet-note campaign-advisory-result" data-result-kind={result.kind} aria-label="Recorded advisory result">
      <h3>Recorded assessment · Demo</h3>
      <strong role="status">{result.label}</strong>
      <p>{result.reason}</p>
      {result.kind === 'vex' ? <>
        <p>Negative canonical assessment: no Incident. This sample is not an infrastructure-failure safety verdict.</p>
        <p>Demo VEX evidence ref: {result.vexRef ?? 'Unavailable — no VEX document supplied'}. No real report download is connected.</p>
      </> : result.kind === 'exploitable' ? <>
        <p>Only the recorded backend Arbiter decision supplies confirmation. This demo does not create a real Incident.</p>
        {result.candidateId && <Button size="xs" variant="secondary" onClick={() => { if (result.candidateId) onFocusCandidate(result.candidateId); }}>Inspect confirmed sample candidate</Button>}
      </> : <p>No VEX or Incident conclusion is generated from missing evidence, failure, cancellation or budget exhaustion.</p>}
    </section>
  );
}
