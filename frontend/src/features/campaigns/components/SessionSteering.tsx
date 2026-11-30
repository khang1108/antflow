import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/shared/ui/Button';
import { commandScopeKey, steeringScope, type CampaignCommandPort, type CampaignCommandResult, type CampaignCommandSnapshot } from '../model/campaignCommands';
import type { CampaignRecord } from '../model/campaignWorkspace';
import type { DemoCampaignCommandPort } from '../data/demoCampaignCommands';
import { CommandSimulationControls } from './CommandSimulationControls';

const UNCONNECTED: CampaignCommandSnapshot = { mode: 'connected', actor: { id: '', label: 'Capabilities unavailable' }, pendingCount: 0, results: [] };
const noSubscribe = () => () => undefined;
const noSnapshot = () => UNCONNECTED;

export function SessionSteering({ campaign, sessionId, replay, port, demoControls, onClose }: {
  campaign: CampaignRecord;
  sessionId: string | null;
  replay: boolean;
  port?: CampaignCommandPort;
  demoControls?: DemoCampaignCommandPort;
  onClose: () => void;
}) {
  const commandState = useSyncExternalStore(port?.subscribe ?? noSubscribe, port?.getSnapshot ?? noSnapshot, port?.getSnapshot ?? noSnapshot);
  const [scope, setScope] = useState(() => steeringScope(campaign, sessionId, replay));
  const [hint, setHint] = useState('');
  const [confirm, setConfirm] = useState<'pause' | 'stop' | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<CampaignCommandResult | null>(null);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const mounted = useRef(true);
  const activeScope = scope ? { ...scope, view: replay ? 'replay' as const : 'live' as const } : null;
  const activeKey = activeScope ? commandScopeKey(activeScope) : '';
  const scopeRef = useRef(activeKey);
  useEffect(() => { scopeRef.current = activeKey; }, [activeKey]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const capabilities = activeScope ? port?.capabilities(activeScope) : undefined;
  const unavailable = !port ? 'Command adapter unavailable.' : !activeScope ? 'Session/target context unavailable.' : replay ? 'Replay is always read-only.' : result?.status === 'stale' && result.scopeKey === activeKey ? 'Stale acknowledgement. Refresh command context and review before resubmission.' : !(['hint', 'pause', 'stop'] as const).some((action) => capabilities?.[action].state === 'allowed') ? capabilities?.hint.reason ?? 'Capabilities unavailable.' : '';
  const canHint = capabilities?.hint.state === 'allowed' && !replay;
  const canPause = capabilities?.pause.state === 'allowed' && !replay;
  const canStop = capabilities?.stop.state === 'allowed' && !replay;
  const selected = campaign.sessions.find((session) => session.id === sessionId);
  const send = async (action: 'hint' | 'pause' | 'stop') => {
    if (lock.current || !port || !activeScope) return;
    const decision = port.capabilities(activeScope)[action];
    if (decision.state !== 'allowed' || replay) { setNotice(decision.reason || 'Replay is read-only.'); return; }
    if (action === 'hint' && !hint.trim()) { setNotice('Enter a hint before sending.'); return; }
    const submittedKey = commandScopeKey(activeScope);
    lock.current = true; setPending(true); setResult(null); setNotice('');
    try {
      const response = await port.submit(action === 'hint' ? { action, scope: activeScope, message: hint } : { action, scope: activeScope });
      if (mounted.current && scopeRef.current === submittedKey) { setResult(response); if (response.status === 'acknowledged') setConfirm(null); }
    } catch {
      if (mounted.current && scopeRef.current === submittedKey) setNotice('Command unavailable. No acknowledgement received; no successful state is assumed.');
    } finally { lock.current = false; if (mounted.current) setPending(false); }
  };
  return (
    <>
      <div className="campaign-panel-heading"><h2>Session steering · {port ? commandState.mode === 'demo' ? 'Demo' : 'Live' : 'Unavailable'}</h2></div>
      <div className="campaign-feed campaign-command-panel">
        {demoControls && <CommandSimulationControls port={demoControls} />}
        <p><strong>{selected?.role ?? 'Session unavailable'}</strong> · {sessionId ?? 'No recipient selected'}</p>
        <p>{selected?.task ?? 'Task unavailable'}</p>
        <p className="campaign-muted">Hint cannot expand scope, IAM, budgets or approvals. No resume, shell, production or PR approval action exists here.</p>
        {unavailable && <p role="status">{unavailable}</p>}
        <label htmlFor="campaign-steering-hint">Hint to selected session</label>
        <textarea id="campaign-steering-hint" value={hint} maxLength={1000} rows={4} disabled={pending || !canHint || Boolean(unavailable)} onChange={(event) => setHint(event.target.value)} placeholder="Guidance only. Do not include secrets." />
        <Button size="xs" disabled={pending || !canHint || Boolean(unavailable) || !hint.trim()} onClick={() => { void send('hint'); }}>{pending ? 'Request pending…' : 'Send hint request'}</Button>
        <div className="campaign-command-actions">
          <Button size="xs" variant="secondary" disabled={pending || !canPause || Boolean(unavailable)} onClick={() => setConfirm('pause')}>Request pause</Button>
          <Button size="xs" variant="secondary" disabled={pending || !canStop || Boolean(unavailable)} onClick={() => setConfirm('stop')}>Request stop</Button>
        </div>
        {confirm && <section className="campaign-command-confirm" aria-label={`Confirm ${confirm} request`}>
          <p>Request {confirm} for {selected?.role ?? 'unavailable session'} / {sessionId}. Pending is not an acknowledged paused/stopped state.</p>
          <Button size="xs" disabled={pending || Boolean(unavailable) || capabilities?.[confirm].state !== 'allowed'} onClick={() => { void send(confirm); }}>Confirm {confirm} request</Button>
          <Button size="xs" variant="ghost" disabled={pending} onClick={() => setConfirm(null)}>Cancel request</Button>
        </section>}
        <Button size="xs" variant="ghost" disabled={pending} onClick={() => { setScope(steeringScope(campaign, sessionId, replay)); setConfirm(null); setResult(null); setNotice('Context refreshed. Review before submitting again.'); }}>Refresh command context</Button>
        {notice && <p role="status">{notice}</p>}
        {pending && <p role="status">Awaiting acknowledgement; no domain state change is assumed.</p>}
        {!replay && result?.scopeKey === activeKey && <section data-command-status={result.status} aria-label="Command result"><strong>{result.status} · {result.simulated ? 'Simulated' : 'Recorded response'}</strong><p>{result.message}</p><p>Audit ref: {result.auditRef ?? 'Unavailable'}</p></section>}
      </div>
      <div className="campaign-communication-footer"><Button size="xs" variant="secondary" onClick={onClose}>Back to Communication</Button></div>
    </>
  );
}
