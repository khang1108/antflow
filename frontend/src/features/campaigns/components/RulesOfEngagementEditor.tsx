import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { commandScopeKey, type CampaignCommandPort, type CampaignCommandResult, type CampaignCommandScope } from '../model/campaignCommands';
import { roeDraftIssue, type RulesOfEngagementDraft, type RulesOfEngagementVersion } from '../model/targetSecurity';

const lines = (value: string) => value.split('\n').map((item) => item.trim()).filter(Boolean);
export function RulesOfEngagementEditor({ scope, versions, port }: { scope: CampaignCommandScope | null; versions: readonly RulesOfEngagementVersion[]; port?: CampaignCommandPort }) {
  const current = versions.at(-1);
  const [include, setInclude] = useState(current?.include.join('\n') ?? '');
  const [exclude, setExclude] = useState(current?.exclude.join('\n') ?? '');
  const [rate, setRate] = useState(String(current?.maxRequestsPerSecond ?? 1));
  const [intensity, setIntensity] = useState<'low' | 'normal'>(current?.intensity ?? 'low');
  const [vaultRefs, setVaultRefs] = useState<readonly string[]>(current?.vaultReferences ?? []);
  const [revision, setRevision] = useState(current?.revision ?? 0);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<CampaignCommandResult | null>(null);
  const lock = useRef(false); const mounted = useRef(true);
  const key = scope ? commandScopeKey(scope) : '';
  const activeKey = useRef(key);
  useEffect(() => { activeKey.current = key; }, [key]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const capability = scope ? port?.capabilities(scope).save_roe : undefined;
  const unavailable = !port || !scope ? 'Target/RoE adapter unavailable.' : scope.view === 'replay' ? 'Replay is read-only; current effective config is not reconstructed here.' : capability?.state !== 'allowed' ? capability?.reason ?? 'Capabilities unavailable.' : '';
  const stale = (current?.revision ?? 0) !== revision || (result?.status === 'stale' && result.scopeKey === key);
  const choices = scope?.view === 'live' ? port?.vaultReferences?.(scope) ?? [] : [];
  const draft: RulesOfEngagementDraft = { include: lines(include), exclude: lines(exclude), maxRequestsPerSecond: Number(rate), intensity, vaultReferences: vaultRefs };
  const issue = roeDraftIssue(draft);
  const submit = async () => {
    if (lock.current || !port || !scope) return;
    if (unavailable || issue || stale || port.capabilities(scope).save_roe.state !== 'allowed') { setNotice(unavailable || issue || 'RoE changed; reload and review.'); return; }
    const submittedKey = key; lock.current = true; setPending(true); setNotice(''); setResult(null);
    try {
      const response = await port.submit({ action: 'save_roe', scope, draft, expectedRoeRevision: revision });
      if (mounted.current && activeKey.current === submittedKey) {
        setResult(response);
        if (response.status === 'acknowledged') setRevision(port.getSnapshot().rulesOfEngagement?.filter((version) => version.targetId === scope.targetId).at(-1)?.revision ?? revision);
      }
    } catch { if (mounted.current && activeKey.current === submittedKey) setNotice('No acknowledgement; no effective configuration change is assumed.'); }
    finally { lock.current = false; if (mounted.current) setPending(false); }
  };
  return <section aria-label="Rules of Engagement">
    <h3>Rules of Engagement</h3>
    <p>Draft scope is not an IAM grant. Hard denies, sandbox isolation, budgets and human approval ceilings always take precedence.</p>
    <h4>Current effective configuration · {port?.getSnapshot().mode === 'demo' ? 'Simulation only' : 'Not connected'}</h4>
    {current && scope?.view === 'live' ? <><pre className="campaign-check-preview">{JSON.stringify({ include: current.include, exclude: current.exclude, requestsPerSecond: current.maxRequestsPerSecond, intensity: current.intensity, vaultReferences: current.vaultReferences }, null, 2)}</pre><p>Version {current.revision} · {current.actorId} · audit {current.auditRef} · not applied to any real worker/runtime</p></> : <p>Effective configuration not supplied. This does not mean unlimited scope or rate.</p>}
    {unavailable && <p role="status">{unavailable}</p>}
    {stale && <p role="status">RoE changed. Draft preserved; reload effective config and review before saving.</p>}
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label>Included relative repo paths / HTTP route patterns (one per line)<textarea aria-label="Included relative repo paths / HTTP route patterns (one per line)" rows={3} maxLength={4000} value={include} disabled={pending || Boolean(unavailable)} onChange={(event) => setInclude(event.target.value)} /></label>
      <label>Excluded scope (one per line; exclusion wins)<textarea aria-label="Excluded scope (one per line; exclusion wins)" rows={3} maxLength={4000} value={exclude} disabled={pending || Boolean(unavailable)} onChange={(event) => setExclude(event.target.value)} /></label>
      <label>Requests per second (Demo ceiling: 5; actual backend ceiling unavailable)<input type="number" min={1} max={5} step={1} value={rate} disabled={pending || Boolean(unavailable)} onChange={(event) => setRate(event.target.value)} /></label>
      <label>Intensity<select aria-label="Intensity" value={intensity} disabled={pending || Boolean(unavailable)} onChange={(event) => { if (event.target.value === 'low' || event.target.value === 'normal') setIntensity(event.target.value); }}><option value="low">Low</option><option value="normal">Normal</option></select></label>
      <label>Vault references only (optional; no account secrets)<select aria-label="Vault references only (optional; no account secrets)" multiple size={2} value={[...vaultRefs]} disabled={pending || Boolean(unavailable)} onChange={(event) => setVaultRefs([...event.target.selectedOptions].map((option) => option.value))}>{choices.map((ref) => <option key={ref.id} value={ref.id}>{ref.label}</option>)}</select></label>
      {choices.length === 0 && <p>No authorized reference metadata supplied. Raw credentials cannot be entered here.</p>}
      {issue && <p>{issue}</p>}
      <div className="campaign-command-actions"><Button size="xs" type="submit" disabled={pending || Boolean(unavailable) || stale || Boolean(issue)}>{pending ? 'RoE request pending…' : 'Save RoE request'}</Button>
        <Button size="xs" type="button" variant="ghost" disabled={pending} onClick={() => { setInclude(current?.include.join('\n') ?? ''); setExclude(current?.exclude.join('\n') ?? ''); setRate(String(current?.maxRequestsPerSecond ?? 1)); setIntensity(current?.intensity ?? 'low'); setVaultRefs(current?.vaultReferences ?? []); setRevision(current?.revision ?? 0); setResult(null); setNotice('Current configuration loaded; review before saving.'); }}>Reload effective RoE</Button></div>
    </form>
    {pending && <p role="status">Awaiting acknowledgement; displayed effective config is unchanged until a scoped result arrives.</p>}
    {notice && <p role="status">{notice}</p>}
    {scope?.view === 'live' && result?.scopeKey === key && <p role="status" data-roe-status={result.status}>{result.status} · {result.simulated ? 'Simulated' : 'Recorded response'} — {result.message} · audit {result.auditRef ?? 'Unavailable'}</p>}
    <details><summary>RoE history {!port || !scope || scope.view === 'replay' ? '(unavailable)' : `(${versions.length})`}</summary>{versions.map((version) => <p key={version.id}>Version {version.revision} · {version.actorId} · audit {version.auditRef}</p>)}</details>
  </section>;
}
