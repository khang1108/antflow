import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/shared/ui/Button';
import { commandScopeKey, type CampaignCommandPort, type CampaignCommandResult, type CampaignCommandScope, type CampaignCommandSnapshot, type FindingFeedbackVerdict } from '../model/campaignCommands';
import type { DemoCampaignCommandPort } from '../data/demoCampaignCommands';
import { CommandSimulationControls } from './CommandSimulationControls';
import '../styles/campaigns.css';

const UNAVAILABLE: CampaignCommandSnapshot = { mode: 'connected', actor: { id: '', label: 'Unavailable' }, pendingCount: 0, results: [] };
const noSubscribe = () => () => undefined;
const noSnapshot = () => UNAVAILABLE;
const VERDICTS = [ ['tp', 'True positive'], ['fp', 'False positive'], ['accepted_risk', 'Accepted risk'], ['duplicate', 'Duplicate'] ] as const;

export function FindingFeedback({ incomingScope, findings, initialFindingId = '', replay = false, port, demoControls }: {
  incomingScope: CampaignCommandScope | null;
  findings: readonly { id: string; label: string }[];
  initialFindingId?: string;
  replay?: boolean;
  port?: CampaignCommandPort;
  demoControls?: DemoCampaignCommandPort;
}) {
  const state = useSyncExternalStore(port?.subscribe ?? noSubscribe, port?.getSnapshot ?? noSnapshot, port?.getSnapshot ?? noSnapshot);
  const [scope, setScope] = useState(incomingScope);
  const [findingId, setFindingId] = useState(initialFindingId);
  const [verdict, setVerdict] = useState<FindingFeedbackVerdict>('tp');
  const [reason, setReason] = useState('');
  const [duplicateKey, setDuplicateKey] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<CampaignCommandResult | null>(null);
  const panel = useRef<HTMLDetailsElement>(null);
  const mounted = useRef(true);
  const lock = useRef(false);
  const activeScope = scope ? { ...scope, view: replay ? 'replay' as const : 'live' as const } : null;
  const key = JSON.stringify([activeScope ? commandScopeKey(activeScope) : '', findingId]);
  const activeKey = useRef(key);
  useEffect(() => { activeKey.current = key; }, [key]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const capability = activeScope ? port?.capabilities(activeScope).feedback : undefined;
  const unavailable = !port || !activeScope ? 'Feedback adapter/authorized target context is not connected.' : replay ? 'Replay is read-only.' : result?.status === 'stale' && result.scopeKey === (activeScope ? commandScopeKey(activeScope) : '') ? 'Stale response. Refresh feedback context and review before resubmission.' : capability?.state !== 'allowed' ? capability?.reason ?? 'Capabilities unavailable.' : '';
  const duplicates = !replay && activeScope && findingId ? port?.feedbackDuplicates?.(activeScope, findingId) ?? [] : [];
  const duplicate = duplicates.find((item) => JSON.stringify([item.campaignId, item.findingId]) === duplicateKey);
  const submit = async () => {
    if (lock.current || !port || !activeScope) return;
    if (unavailable || port.capabilities(activeScope).feedback.state !== 'allowed') { setNotice(unavailable || 'Feedback denied.'); return; }
    if (!findings.some((item) => item.id === findingId) || !reason.trim() || (verdict === 'duplicate' && !duplicate)) { setNotice('Select a finding, supply a reason and an authorized duplicate reference when required.'); return; }
    const submittedKey = key;
    lock.current = true; setPending(true); setResult(null); setNotice('');
    try {
      const response = await port.submit({ action: 'feedback', scope: activeScope, findingId, verdict, reason, ...(verdict === 'duplicate' && duplicate ? { duplicateOf: { campaignId: duplicate.campaignId, findingId: duplicate.findingId } } : {}) });
      if (mounted.current && activeKey.current === submittedKey) setResult(response);
    } catch { if (mounted.current && activeKey.current === submittedKey) setNotice('No acknowledgement received. Feedback is not treated as accepted.'); }
    finally { lock.current = false; if (mounted.current) setPending(false); }
  };
  const history = !replay && scope ? state.feedback?.filter((item) => item.campaignId === scope.campaignId && item.targetId === scope.targetId && item.findingId === findingId) ?? [] : [];
  return (
    <details ref={panel} className="campaign-ui campaign-feedback-form">
      <summary>Finding feedback · {port ? state.mode === 'demo' ? 'Demo' : 'Connected' : 'Not connected'}</summary>
      <p>Feedback is an accountable human assessment, not a verifier verdict or a PR approval. It never rewrites evidence.</p>
      {demoControls && <CommandSimulationControls port={demoControls} />}
      {unavailable && <p role="status">{unavailable}</p>}
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <label>Finding<select aria-label="Finding" value={findingId} disabled={pending} onChange={(event) => { setFindingId(event.target.value); setResult(null); setDuplicateKey(''); }}><option value="">Select finding</option>{findings.map((finding) => <option value={finding.id} key={finding.id}>{finding.label}</option>)}</select></label>
        <label>Assessment<select aria-label="Assessment" value={verdict} disabled={pending || Boolean(unavailable)} onChange={(event) => {
          const next = VERDICTS.find(([id]) => id === event.target.value)?.[0];
          if (next) { setVerdict(next); setDuplicateKey(''); }
        }}>{VERDICTS.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label>
        <label>Reason (required; no secrets)<textarea aria-label="Reason (required; no secrets)" value={reason} maxLength={2000} rows={3} disabled={pending || Boolean(unavailable)} onChange={(event) => setReason(event.target.value)} /></label>
        {verdict === 'duplicate' && <label>Authorized duplicate reference<select aria-label="Authorized duplicate reference" value={duplicateKey} disabled={pending || Boolean(unavailable)} onChange={(event) => setDuplicateKey(event.target.value)}><option value="">{duplicates.length ? 'Select duplicate finding' : 'No authorized duplicate references available'}</option>{duplicates.map((item) => <option key={JSON.stringify([item.campaignId, item.findingId])} value={JSON.stringify([item.campaignId, item.findingId])}>{item.label}</option>)}</select></label>}
        <div className="campaign-command-actions"><Button size="xs" type="submit" disabled={pending || Boolean(unavailable) || !findingId || !reason.trim() || (verdict === 'duplicate' && !duplicate)}>{pending ? 'Feedback pending…' : 'Submit feedback request'}</Button>
          <Button size="xs" variant="ghost" type="button" disabled={pending} onClick={() => { if (panel.current) panel.current.open = false; panel.current?.querySelector<HTMLElement>('summary')?.focus(); }}>Cancel feedback</Button>
          <Button size="xs" variant="ghost" type="button" disabled={pending} onClick={() => { setScope(incomingScope); setResult(null); setNotice('Context refreshed; review before resubmitting.'); }}>Refresh feedback context</Button></div>
      </form>
      {notice && <p role="status">{notice}</p>}
      {pending && <p role="status">Awaiting scoped acknowledgement; no verdict changes are assumed.</p>}
      {!replay && result?.scopeKey === (activeScope ? commandScopeKey(activeScope) : '') && <p role="status" data-feedback-status={result.status}>{result.status} · {result.simulated ? 'Simulated' : 'Recorded response'} — {result.message} · Audit: {result.auditRef ?? 'Unavailable'}</p>}
      <h4>Feedback history {state.mode === 'demo' ? '(last 50 local demo receipts)' : ''}</h4>
      {replay ? <p>Feedback history is unavailable in Replay until a backend record-cursor contract is supplied.</p> : history.length === 0 ? <p>No acknowledged feedback for this finding.</p> : history.map((receipt) => <article key={receipt.id}><strong>{receipt.verdict} · {receipt.recordedAt}</strong><p>{receipt.reasonSummary}</p><p>{receipt.actorId} · audit {receipt.auditRef}</p>{receipt.duplicateOf && <p>Duplicate: {receipt.duplicateOf.campaignId} / {receipt.duplicateOf.findingId}</p>}</article>)}
    </details>
  );
}
