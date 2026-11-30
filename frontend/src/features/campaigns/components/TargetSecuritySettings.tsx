import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/shared/ui/Button';
import { CampaignDialog } from './CampaignDialog';
import { CommandSimulationControls } from './CommandSimulationControls';
import { RulesOfEngagementEditor } from './RulesOfEngagementEditor';
import { commandScopeKey, targetCommandScope, type CampaignCommandPort, type CampaignCommandRequest, type CampaignCommandResult, type CampaignCommandScope, type CampaignCommandSnapshot } from '../model/campaignCommands';
import { invariantCheckIssue, invariantFreezeIssue, type InvariantVersion } from '../model/targetSecurity';
import type { CampaignSourceSnapshot } from '../data/campaignSource';
import type { DemoCampaignCommandPort } from '../data/demoCampaignCommands';

const UNAVAILABLE: CampaignCommandSnapshot = { mode: 'connected', actor: { id: '', label: 'Unavailable' }, pendingCount: 0, results: [] };
const noSubscribe = () => () => undefined;
const noSnapshot = () => UNAVAILABLE;

export function TargetSecuritySettings({ open, onClose, source, initialTargetId = '', replay = false, port, demoControls }: {
  open: boolean; onClose: () => void; source: CampaignSourceSnapshot; initialTargetId?: string; replay?: boolean;
  port?: CampaignCommandPort; demoControls?: DemoCampaignCommandPort;
}) {
  const state = useSyncExternalStore(port?.subscribe ?? noSubscribe, port?.getSnapshot ?? noSnapshot, port?.getSnapshot ?? noSnapshot);
  const [targetId, setTargetId] = useState(initialTargetId);
  const [scope, setScope] = useState<CampaignCommandScope | null>(() => {
    const target = source.targets?.find((item) => item.id === initialTargetId);
    return target ? targetCommandScope(target, replay) : null;
  });
  const activeScope = scope ? { ...scope, view: replay ? 'replay' as const : 'live' as const } : null;
  return <CampaignDialog open={open} title={`Target security settings · ${port ? state.mode === 'demo' ? 'Demo' : 'Connected' : 'Not connected'}`} onClose={onClose}>
    <p>Target-scoped governance only. No IAM, PR publication, production or merge rights are granted here.</p>
    {demoControls && <CommandSimulationControls port={demoControls} />}
    <label>Target<select aria-label="Target" value={targetId} onChange={(event) => {
      const target = source.targets?.find((item) => item.id === event.target.value);
      setTargetId(target?.id ?? ''); setScope(target ? targetCommandScope(target, replay) : null);
    }}><option value="">{source.targets?.length ? 'Choose target' : 'Target catalog unavailable'}</option>{source.targets?.map((target) => <option key={target.id} value={target.id}>{target.label}</option>)}</select></label>
    <Button size="xs" variant="ghost" onClick={() => { const target = source.targets?.find((item) => item.id === targetId); setScope(target ? targetCommandScope(target, replay) : null); }}>Refresh target context (no command)</Button>
    <InvariantEditor key={targetId} scope={activeScope} versions={!replay ? state.invariants?.filter((version) => version.targetId === targetId) ?? [] : []} actorId={state.actor.id} port={port} />
    <RulesOfEngagementEditor key={`roe:${targetId}`} scope={activeScope} versions={!replay ? state.rulesOfEngagement?.filter((version) => version.targetId === targetId) ?? [] : []} port={port} />
    <p className="campaign-muted">Simulation only: generated previews/evidence are fixed demo records, not LLM output or runtime tests. No check or RoE setting is used by real workers. Closing does not cancel requests already submitted.</p>
  </CampaignDialog>;
}

function InvariantEditor({ scope, versions, actorId, port }: { scope: CampaignCommandScope | null; versions: readonly InvariantVersion[]; actorId: string; port?: CampaignCommandPort }) {
  const current = versions.at(-1);
  const [text, setText] = useState(current?.text ?? '');
  const [pin, setPin] = useState(() => current ? { id: current.id, revision: current.revision } : null);
  const [reviewForm, setReviewForm] = useState({ key: '', reason: '', read: false });
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<CampaignCommandResult | null>(null);
  const mounted = useRef(true); const lock = useRef(false);
  const key = scope ? commandScopeKey(scope) : '';
  const activeKey = useRef(key);
  useEffect(() => { activeKey.current = key; }, [key]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const dirty = text.trim() !== (current?.text ?? '');
  const stale = (current?.id ?? null) !== (pin?.id ?? null) || current?.revision !== pin?.revision || (result?.status === 'stale' && result.scopeKey === key);
  const capability = scope ? port?.capabilities(scope) : undefined;
  const unavailable = !port || !scope ? 'Authorized target/action adapter unavailable.' : scope.view === 'replay' ? 'Replay is read-only; current invariant records are not reconstructed here.' : !(['draft_invariant', 'review_invariant', 'freeze_invariant'] as const).some((action) => capability?.[action].state === 'allowed') ? capability?.draft_invariant.reason ?? 'Capabilities unknown.' : '';
  const syncPin = () => {
    const latest = port?.getSnapshot().invariants?.filter((version) => version.targetId === scope?.targetId).at(-1);
    setPin(latest ? { id: latest.id, revision: latest.revision } : null);
  };
  const send = async (action: 'draft_invariant' | 'review_invariant' | 'freeze_invariant', decision: 'approved' | 'rejected' = 'approved') => {
    if (lock.current || !scope || !port) return;
    if (port.capabilities(scope)[action].state !== 'allowed' || stale) { setNotice('Action unavailable or version changed; reload and review.'); return; }
    let request: CampaignCommandRequest;
    if (action === 'draft_invariant') request = { action, scope, text, baseVersionId: pin?.id ?? null };
    else if (!pin || dirty) { setNotice('Generate/reload the exact version before review or freeze.'); return; }
    else request = action === 'review_invariant' ? { action, scope, versionId: pin.id, expectedVersionRevision: pin.revision, decision, reason, reviewedExplanation } : { action, scope, versionId: pin.id, expectedVersionRevision: pin.revision };
    const submittedKey = key; lock.current = true; setPending(true); setNotice(''); setResult(null);
    try {
      const response = await port.submit(request);
      if (mounted.current && activeKey.current === submittedKey) { setResult(response); if (response.status === 'acknowledged') { syncPin(); if (action === 'draft_invariant') setReviewForm({ key: '', reason: '', read: false }); } }
    } catch { if (mounted.current && activeKey.current === submittedKey) setNotice('No acknowledgement; no usable/frozen state is assumed.'); }
    finally { lock.current = false; if (mounted.current) setPending(false); }
  };
  const checkIssue = current ? invariantCheckIssue(current) : 'No operationalized check supplied.';
  const freezeIssue = current ? invariantFreezeIssue(current) : 'No reviewed version.';
  const selfReview = current?.authorId === actorId;
  const reviewKey = JSON.stringify([actorId, current?.id, current?.revision]);
  const activeReview = reviewForm.key === reviewKey ? reviewForm : { key: reviewKey, reason: '', read: false };
  const { reason, read: reviewedExplanation } = activeReview;
  return <section aria-label="Invariant governance">
    <h3>Business invariant</h3>
    {unavailable && <p role="status">{unavailable}</p>}
    <label>Business intent (natural language; no secrets)<textarea aria-label="Business intent (natural language; no secrets)" rows={4} maxLength={2000} value={text} disabled={pending || Boolean(unavailable) || capability?.draft_invariant.state !== 'allowed'} onChange={(event) => { setText(event.target.value); setReviewForm({ key: '', reason: '', read: false }); }} /></label>
    {dirty && current && <p>Edited/new draft. Previous review/freeze does not apply to this text. The old version remains immutable.</p>}
    {stale && <p role="status">Invariant changed. Explicitly reload current version before another action.</p>}
    <div className="campaign-command-actions"><Button size="xs" disabled={pending || Boolean(unavailable) || capability?.draft_invariant.state !== 'allowed' || stale || !text.trim()} onClick={() => { void send('draft_invariant'); }}>Generate new check version</Button>
      <Button size="xs" variant="ghost" disabled={pending} onClick={() => { setText(current?.text ?? ''); syncPin(); setReviewForm({ key: '', reason: '', read: false }); setResult(null); setNotice('Current version loaded. Review its explanation again.'); }}>Reload current invariant</Button></div>
    {current && <>
      <h4>Version {current.version} · {current.status} · revision {current.revision}</h4>
      <p>{current.explanation}</p>
      <pre className="campaign-check-preview">{JSON.stringify({ scenario: current.check.scenario, impactCheck: current.check.impactCheck }, null, 2)}</pre>
      <p>Valid state: {current.check.validState ? String(current.check.validState.result) : 'Unavailable'} · {current.check.validState?.evidenceRef ?? 'No evidence'}</p>
      <p>Violating state: {current.check.violatingState ? String(current.check.violatingState.result) : 'Unavailable'} · {current.check.violatingState?.evidenceRef ?? 'No evidence'}</p>
      {checkIssue && <p role="status">{checkIssue}</p>}
      {selfReview && <p>Demo separate-reviewer policy: author cannot review this version. Actual backend reviewer policy is not connected.</p>}
      <label className="campaign-checkbox"><input type="checkbox" checked={reviewedExplanation} disabled={pending || Boolean(unavailable) || dirty || stale} onChange={(event) => setReviewForm({ ...activeReview, read: event.target.checked })} /> I reviewed this version's plain-language explanation</label>
      <label>Review reason (required; no secrets)<textarea aria-label="Review reason (required; no secrets)" rows={2} maxLength={1000} value={reason} disabled={pending || Boolean(unavailable) || dirty || stale} onChange={(event) => setReviewForm({ ...activeReview, reason: event.target.value })} /></label>
      <div className="campaign-command-actions">
        <Button size="xs" disabled={pending || Boolean(unavailable) || capability?.review_invariant.state !== 'allowed' || dirty || stale || selfReview || current.status !== 'unreviewed' || !reason.trim() || !reviewedExplanation || Boolean(checkIssue)} onClick={() => { void send('review_invariant', 'approved'); }}>Approve check review</Button>
        <Button size="xs" variant="secondary" disabled={pending || Boolean(unavailable) || capability?.review_invariant.state !== 'allowed' || dirty || stale || selfReview || current.status !== 'unreviewed' || !reason.trim()} onClick={() => { void send('review_invariant', 'rejected'); }}>Reject check review</Button>
        <Button size="xs" disabled={pending || Boolean(unavailable) || capability?.freeze_invariant.state !== 'allowed' || dirty || stale || Boolean(freezeIssue)} onClick={() => { void send('freeze_invariant'); }}>Freeze reviewed version</Button>
      </div>
      <p>Review: {current.review ? `${current.review.decision} by ${current.review.actorId} / ${current.review.reviewedVersionId}` : 'Not reviewed'} · audit {current.auditRef}</p>
      {current.status === 'frozen' && <p>Frozen in simulation only; no runtime or worker policy was changed.</p>}
    </>}
    {pending && <p role="status">Awaiting acknowledgement. No generated/reviewed/frozen success is assumed.</p>}
    {notice && <p role="status">{notice}</p>}
    {result?.scopeKey === key && scope?.view !== 'replay' && <p role="status" data-invariant-status={result.status}>{result.status} · {result.simulated ? 'Simulated' : 'Recorded response'} — {result.message} · audit {result.auditRef ?? 'Unavailable'}</p>}
    <details><summary>Invariant version history {!port || !scope || scope.view === 'replay' ? '(unavailable)' : `(${versions.length})`}</summary>{versions.map((version) => <article key={version.id}><strong>v{version.version} · {version.status} · {version.authorId}</strong><p>{version.text}</p><p>{version.review?.reasonSummary ?? 'No human review'} · audit {version.auditRef}</p></article>)}</details>
  </section>;
}
