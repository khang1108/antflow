import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/shared/ui/Button';
import { CampaignDialog } from './CampaignDialog';
import { CommandSimulationControls } from './CommandSimulationControls';
import { commandScopeKey, targetCommandScope, type CampaignCommandPort, type CampaignCommandResult, type CampaignCommandScope, type CampaignCommandSnapshot } from '../model/campaignCommands';
import type { CampaignSourceSnapshot } from '../data/campaignSource';
import type { DemoCampaignCommandPort } from '../data/demoCampaignCommands';

const UNAVAILABLE: CampaignCommandSnapshot = { mode: 'connected', actor: { id: '', label: 'Unavailable' }, pendingCount: 0, results: [] };
const noSubscribe = () => () => undefined;
const noSnapshot = () => UNAVAILABLE;

export function MissedBugReporter({ open, onClose, source, initialTargetId = '', replay = false, port, demoControls }: {
  open: boolean; onClose: () => void; source: CampaignSourceSnapshot; initialTargetId?: string; replay?: boolean;
  port?: CampaignCommandPort; demoControls?: DemoCampaignCommandPort;
}) {
  const state = useSyncExternalStore(port?.subscribe ?? noSubscribe, port?.getSnapshot ?? noSnapshot, port?.getSnapshot ?? noSnapshot);
  const [targetId, setTargetId] = useState(initialTargetId);
  const [scope, setScope] = useState<CampaignCommandScope | null>(() => {
    const target = source.targets?.find((item) => item.id === initialTargetId);
    return target ? targetCommandScope(target, replay) : null;
  });
  const [description, setDescription] = useState('');
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<CampaignCommandResult | null>(null);
  const lock = useRef(false); const mounted = useRef(true);
  const activeScope = scope ? { ...scope, view: replay ? 'replay' as const : 'live' as const } : null;
  const key = activeScope ? commandScopeKey(activeScope) : '';
  const activeKey = useRef(key);
  useEffect(() => { activeKey.current = key; }, [key]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const capability = activeScope ? port?.capabilities(activeScope).report_missed_bug : undefined;
  const unavailable = !port || !activeScope ? 'Select a registered target; the report adapter/context must be connected.' : replay ? 'Replay is always read-only.' : result?.status === 'stale' && result.scopeKey === key ? 'Stale response. Refresh target context and review before resubmission.' : capability?.state !== 'allowed' ? capability?.reason ?? 'Capabilities unavailable.' : '';
  const refs = !replay ? [...new Map(source.campaigns.filter((record) => record.demoTargetId === targetId)
    .flatMap((record) => (record.evidence ?? []).filter((ref) => ref.availableAt < record.events.length)).map((ref) => [ref.id, ref])).values()] : [];
  const submit = async () => {
    if (lock.current || !port || !activeScope) return;
    if (unavailable || port.capabilities(activeScope).report_missed_bug.state !== 'allowed' || !description.trim()) { setNotice(unavailable || 'A description is required.'); return; }
    const submittedKey = key; lock.current = true; setPending(true); setResult(null); setNotice('');
    try {
      const response = await port.submit({ action: 'report_missed_bug', scope: activeScope, description, evidenceIds });
      if (mounted.current && activeKey.current === submittedKey) setResult(response);
    } catch { if (mounted.current && activeKey.current === submittedKey) setNotice('Report acknowledgement unavailable. No finding or Incident was created.'); }
    finally { lock.current = false; if (mounted.current) setPending(false); }
  };
  const receipts = !replay ? state.missedBugReports?.filter((report) => report.targetId === targetId) ?? [] : [];
  return (
    <CampaignDialog open={open} title={`Report missed bug · ${port ? state.mode === 'demo' ? 'Demo' : 'Connected' : 'Not connected'}`} onClose={onClose}>
      <p>No Incident is required. A human report is unverified input, not an exploit confirmation or permission to expand scope.</p>
      {demoControls && <CommandSimulationControls port={demoControls} />}
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <label>Registered target<select aria-label="Registered target" value={targetId} disabled={pending} onChange={(event) => {
          const target = source.targets?.find((item) => item.id === event.target.value);
          setTargetId(target?.id ?? ''); setScope(target ? targetCommandScope(target, replay) : null); setDescription(''); setEvidenceIds([]); setResult(null);
        }}><option value="">{source.targets?.length ? 'Choose target' : 'Target catalog unavailable'}</option>{source.targets?.map((target) => <option value={target.id} key={target.id}>{target.label}</option>)}</select></label>
        {unavailable && <p role="status">{unavailable}</p>}
        <label>Description (required; no secrets)<textarea aria-label="Description (required; no secrets)" value={description} rows={5} maxLength={2000} disabled={pending || Boolean(unavailable)} onChange={(event) => setDescription(event.target.value)} /></label>
        <label>Authorized evidence refs (optional, up to 10)<select aria-label="Authorized evidence refs (optional, up to 10)" multiple size={3} value={evidenceIds} disabled={pending || Boolean(unavailable)} onChange={(event) => setEvidenceIds([...event.target.selectedOptions].map((option) => option.value).slice(0, 10))}>{refs.map((ref) => <option value={ref.id} key={ref.id}>{ref.label}</option>)}</select></label>
        {refs.length === 0 && <p>No authorized evidence references supplied; no file/URL upload is guessed.</p>}
        <div className="campaign-command-actions"><Button type="submit" size="xs" disabled={pending || Boolean(unavailable) || !description.trim()}>{pending ? 'Report pending…' : 'Submit missed-bug report'}</Button>
          <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={onClose}>Cancel report</Button>
          <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => { const target = source.targets?.find((item) => item.id === targetId); setScope(target ? targetCommandScope(target, replay) : null); setResult(null); setNotice('Target context refreshed; review before resubmitting.'); }}>Refresh target context</Button></div>
      </form>
      {notice && <p role="status">{notice}</p>}
      {pending && <p role="status">Awaiting acknowledgement. No new finding/Incident is assumed.</p>}
      {!replay && result?.scopeKey === key && <p role="status" data-report-status={result.status}>{result.status} · {result.simulated ? 'Simulated' : 'Recorded response'} — {result.message} · Audit {result.auditRef ?? 'Unavailable'}</p>}
      <h3>Reports for selected target</h3>
      {receipts.length === 0 ? <p>No acknowledged report available.</p> : receipts.map((report) => <article key={report.id}><strong>{report.id} · unverified human report</strong><p>{report.descriptionSummary}</p><p>Evidence refs: {report.evidenceIds.join(', ') || 'None supplied'} · audit {report.auditRef}</p></article>)}
      <p className="campaign-muted">Closing does not cancel a request already submitted. Demo receipts do not create Incidents or learning/skill activations.</p>
    </CampaignDialog>
  );
}
