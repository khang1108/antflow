import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/shared/ui/Button';
import { CampaignDialog } from '@/features/campaigns/components/CampaignDialog';
import { CommandSimulationControls } from '@/features/campaigns/components/CommandSimulationControls';
import { commandScopeKey, targetCommandScope, type CampaignCommandPort, type CampaignCommandRequest, type CampaignCommandResult, type CampaignCommandScope, type CampaignCommandSnapshot } from '@/features/campaigns/model/campaignCommands';
import type { CampaignSourceSnapshot } from '@/features/campaigns/data/campaignSource';
import type { DemoCampaignCommandPort } from '@/features/campaigns/data/demoCampaignCommands';
import { PLAYBOOK_SECTIONS, playbookDraftIssue, skillRegressionIssue, type PlaybookSections, type PlaybookVersion } from '../model/playbooks';

const UNAVAILABLE: CampaignCommandSnapshot = { mode: 'connected', actor: { id: '', label: 'Unavailable' }, pendingCount: 0, results: [] };
const noSubscribe = () => () => undefined;
const noSnapshot = () => UNAVAILABLE;
const EMPTY: PlaybookSections = { basis: '', applies_when: '', setup: '', matrix: '', techniques: '', oracle_control: '', impact: '' };

export function PlaybookManager({ open, onClose, source, initialTargetId = '', replay = false, port, demoControls }: {
  open: boolean; onClose: () => void; source: CampaignSourceSnapshot; initialTargetId?: string; replay?: boolean;
  port?: CampaignCommandPort; demoControls?: DemoCampaignCommandPort;
}) {
  const state = useSyncExternalStore(port?.subscribe ?? noSubscribe, port?.getSnapshot ?? noSnapshot, port?.getSnapshot ?? noSnapshot);
  const [targetId, setTargetId] = useState(initialTargetId);
  const [skillId, setSkillId] = useState('');
  const [scope, setScope] = useState<CampaignCommandScope | null>(() => { const target = source.targets?.find((item) => item.id === initialTargetId); return target ? targetCommandScope(target, replay) : null; });
  const activeScope = scope ? { ...scope, view: replay ? 'replay' as const : 'live' as const } : null;
  const target = source.targets?.find((item) => item.id === targetId);
  const rows = activeScope && !replay ? state.playbooks ?? [] : [];
  const library = [...new Map(rows.map((row) => [row.skillId, row.label])).entries()];
  return <CampaignDialog open={open} title={`Playbooks & Skills · ${port ? state.mode === 'demo' ? 'Demo' : 'Connected' : 'Not connected'}`} onClose={onClose}>
    <p>Reusable global skills are separate from target architecture notes. Draft/proposal edits never grant requested tools, PR publication or merge rights.</p>
    {demoControls && <CommandSimulationControls port={demoControls} />}
    <label>Investigation target context<select aria-label="Investigation target context" value={targetId} onChange={(event) => { const next = source.targets?.find((item) => item.id === event.target.value); setTargetId(next?.id ?? ''); setScope(next ? targetCommandScope(next, replay) : null); }}><option value="">{source.targets?.length ? 'Choose registered target' : 'Target catalog unavailable'}</option>{source.targets?.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
    <Button size="xs" variant="ghost" onClick={() => { if (target) setScope(targetCommandScope(target, replay)); }}>Refresh target context (no command)</Button>
    <h3>Global reusable playbook library {state.mode === 'demo' ? '· synthetic presets, not live worker profiles' : ''}</h3>
    {library.length === 0 && <p>Library unavailable for this context; no active-skill count is inferred.</p>}
    <label>Playbook<select aria-label="Playbook" value={skillId} onChange={(event) => setSkillId(library.some(([id]) => id === event.target.value) ? event.target.value : '')}><option value="">Choose playbook</option>{library.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    {skillId && <PlaybookEditor key={`${targetId}:${skillId}`} scope={activeScope} versions={rows.filter((row) => row.skillId === skillId)} port={port} />}
    <h3>Target architecture notes</h3>
    {!replay && target?.orgId && target.commitSha ? <p>Scope: {target.orgId} / {target.id} / {target.commitSha}. No authorized note records supplied; no global skill is substituted.</p> : <p>Notes unavailable: verified organization/target/commit scope is not supplied (or Replay is active). No cross-target memory is guessed.</p>}
    <p className="campaign-muted">All demo comparisons/activation records are synthetic. No regression was executed, no benchmark score is supplied and no real worker skill changes. Closing does not cancel an already submitted request.</p>
  </CampaignDialog>;
}

function PlaybookEditor({ scope, versions, port }: { scope: CampaignCommandScope | null; versions: readonly PlaybookVersion[]; port?: CampaignCommandPort }) {
  const current = versions.at(-1);
  const [sections, setSections] = useState<PlaybookSections>({ ...(current?.sections ?? EMPTY) });
  const [pin, setPin] = useState(() => current ? { id: current.id, revision: current.revision } : null);
  const [triggerId, setTriggerId] = useState('');
  const [pending, setPending] = useState(false); const [notice, setNotice] = useState('');
  const [result, setResult] = useState<CampaignCommandResult | null>(null);
  const [reviewForm, setReviewForm] = useState({ key: '', reason: '', read: false });
  const mounted = useRef(true); const lock = useRef(false);
  const key = scope ? commandScopeKey(scope) : '';
  const activeKey = useRef(key);
  useEffect(() => { activeKey.current = key; }, [key]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const caps = scope ? port?.capabilities(scope) : undefined;
  const unavailable = !port || !scope ? 'Authorized action/context unavailable.' : scope.view === 'replay' ? 'Replay is read-only; current library is not reconstructed here.' : !(['save_playbook_draft', 'propose_skill', 'request_skill_regression', 'request_skill_activation', 'review_skill_activation'] as const).some((action) => caps?.[action].state === 'allowed') ? caps?.save_playbook_draft.reason ?? 'Capabilities unknown.' : '';
  const stale = (pin?.id ?? null) !== (current?.id ?? null) || pin?.revision !== current?.revision || (result?.status === 'stale' && result.scopeKey === key);
  const dirty = PLAYBOOK_SECTIONS.some((section) => sections[section] !== current?.sections[section]);
  const issue = playbookDraftIssue(sections);
  const triggers = scope?.view === 'live' ? port?.skillProposalTriggers?.(scope) ?? [] : [];
  const actorId = port?.getSnapshot().actor.id;
  const reviewKey = JSON.stringify([actorId, current?.id, current?.revision]);
  const activeReview = reviewForm.key === reviewKey ? reviewForm : { key: reviewKey, reason: '', read: false };
  const proposalContextMismatch = Boolean(current?.proposal && current.proposal.trigger.targetId !== scope?.targetId);
  const syncPin = () => { const latest = port?.getSnapshot().playbooks?.filter((version) => version.skillId === current?.skillId).at(-1); setPin(latest ? { id: latest.id, revision: latest.revision } : null); };
  const send = async (action: 'save_playbook_draft' | 'propose_skill' | 'request_skill_regression' | 'request_skill_activation' | 'review_skill_activation', decision: 'approved' | 'rejected' = 'approved') => {
    if (lock.current || !port || !scope || !pin || !current) return;
    if (stale || port.capabilities(scope)[action].state !== 'allowed' || (action !== 'save_playbook_draft' && (dirty || proposalContextMismatch))) { setNotice('Capability/version/draft context changed; reload and review.'); return; }
    const request: CampaignCommandRequest = action === 'save_playbook_draft' ? { action, scope, skillId: current.skillId, baseVersionId: pin.id, sections }
      : action === 'propose_skill' ? { action, scope, versionId: pin.id, expectedVersionRevision: pin.revision, triggerId }
        : action === 'review_skill_activation' ? { action, scope, versionId: pin.id, expectedVersionRevision: pin.revision, activationRequestId: current.activationRequest?.id ?? '', decision, reason: activeReview.reason, reviewedDiff: activeReview.read }
          : { action, scope, versionId: pin.id, expectedVersionRevision: pin.revision };
    const submittedKey = key; lock.current = true; setPending(true); setNotice(''); setResult(null);
    try { const response = await port.submit(request); if (mounted.current && activeKey.current === submittedKey) { setResult(response); if (response.status === 'acknowledged') syncPin(); } }
    catch { if (mounted.current && activeKey.current === submittedKey) setNotice('Acknowledgement unavailable; no proposal, report or activation is assumed.'); }
    finally { lock.current = false; if (mounted.current) setPending(false); }
  };
  const previous = versions.length > 1 ? versions[versions.length - 2] : undefined;
  const regressionIssue = current ? skillRegressionIssue(current) : 'Report unavailable.';
  const authorCanPropose = current?.authorId === actorId;
  const activation = current?.activationRequest;
  const selfReview = current?.authorId === actorId || current?.proposal?.authorId === actorId || activation?.requestedBy === actorId;
  const staleRequest = Boolean(activation && activation.versionRevision !== current?.revision);
  const activeVersion = versions.filter((version) => version.status === 'active').at(-1);
  const cannotReview = pending || Boolean(unavailable) || caps?.review_skill_activation.state !== 'allowed' || stale || dirty || proposalContextMismatch || selfReview || activation?.status !== 'pending' || staleRequest || !activeReview.reason.trim();
  return <section aria-label="Playbook detail">
    <h3>{current?.label ?? 'Selected playbook unavailable'}</h3>
    {unavailable && <p role="status">{unavailable}</p>}
    {stale && <p role="status">Version changed; draft preserved until explicit reload.</p>}
    {proposalContextMismatch && <p role="status">Proposal belongs to {current?.proposal?.trigger.targetId}. Return to that target context for proposal/regression/activation actions.</p>}
    <p>Version {current?.version ?? 'Unavailable'} · {current?.status ?? 'Unknown'} · {current?.authorId ?? 'Unknown author'}</p>
    {PLAYBOOK_SECTIONS.map((section) => <label key={section}>{section === 'oracle_control' ? 'oracle / control' : section}<textarea aria-label={section === 'oracle_control' ? 'oracle / control' : section} rows={3} maxLength={2000} value={sections[section]} disabled={pending || Boolean(unavailable) || caps?.save_playbook_draft.state !== 'allowed'} onChange={(event) => { setSections((value) => ({ ...value, [section]: event.target.value })); setReviewForm({ ...activeReview, read: false }); }} /></label>)}
    {dirty && <p>Edited draft: any prior proposal/regression/activation applies to the old immutable content version, not this draft.</p>}
    {issue && <p>{issue}</p>}
    <div className="campaign-command-actions"><Button size="xs" disabled={pending || Boolean(unavailable) || caps?.save_playbook_draft.state !== 'allowed' || stale || Boolean(issue) || !current} onClick={() => { void send('save_playbook_draft'); }}>Save new draft version</Button>
      <Button size="xs" variant="ghost" disabled={pending} onClick={() => { setSections({ ...(current?.sections ?? EMPTY) }); syncPin(); setTriggerId(''); setResult(null); setNotice('Current content loaded; review again.'); }}>Reload current playbook</Button></div>
    <label>Grounded improvement trigger<select aria-label="Grounded improvement trigger" value={triggerId} disabled={pending || Boolean(unavailable)} onChange={(event) => setTriggerId(event.target.value)}><option value="">{triggers.length ? 'Choose evidence-backed trigger' : 'No eligible source supplied'}</option>{triggers.map((trigger) => <option key={trigger.id} value={trigger.id}>{trigger.kind} · {trigger.label}</option>)}</select></label>
    <p>Ordinary Campaign completion is not an improvement trigger. Missing held-out bypass summaries are not fabricated.</p>
    <div className="campaign-command-actions"><Button size="xs" disabled={pending || Boolean(unavailable) || caps?.propose_skill.state !== 'allowed' || !authorCanPropose || stale || dirty || current?.status !== 'draft' || !triggers.some((trigger) => trigger.id === triggerId)} onClick={() => { void send('propose_skill'); }}>Submit skill proposal</Button>
      <Button size="xs" variant="secondary" disabled={pending || Boolean(unavailable) || caps?.request_skill_regression.state !== 'allowed' || proposalContextMismatch || stale || dirty || current?.status !== 'proposed'} onClick={() => { void send('request_skill_regression'); }}>Request regression report</Button></div>
    {current?.status === 'draft' && !authorCanPropose && <p>Demo policy: only the draft author submits its proposal; another engineer may create a new draft.</p>}
    <p>Proposal: {current?.proposal ? `${current.proposal.trigger.kind} / ${current.proposal.trigger.label}` : 'Not supplied'} · audit {current?.auditRef ?? 'Unavailable'}</p>
    <h4>Regression report</h4>
    {current?.regression ? <><p>{current.regression.simulated ? 'Synthetic comparison — not a benchmark result' : 'Recorded report'} · version {current.regression.versionId}</p><p>Recall: {current.regression.recall} · precision: {current.regression.precision}</p><p>{current.regression.sourceRef} · {current.regression.limitation}</p></> : <p>{current?.regressionState === 'unavailable' ? 'Report requested but unavailable. Not pass.' : 'No comparable report supplied. Not pass.'}</p>}
    {regressionIssue && <p>{regressionIssue}</p>}
    <h4>Four-eyes activation governance</h4>
    <p>Current active Demo artifact: {activeVersion ? `v${activeVersion.version} / ${activeVersion.id}` : 'Unavailable'}. This never changes real worker profiles or PR approval rights.</p>
    <Button size="xs" disabled={pending || Boolean(unavailable) || caps?.request_skill_activation.state !== 'allowed' || !authorCanPropose || proposalContextMismatch || stale || dirty || current?.status !== 'proposed' || Boolean(regressionIssue) || (activation?.status === 'pending' && !staleRequest)} onClick={() => { void send('request_skill_activation'); }}>Request activation review</Button>
    <p>Activation request: {activation ? `${activation.id} / ${activation.status} / ${activation.versionId} revision ${activation.versionRevision}` : 'Not requested'}</p>
    {staleRequest && activation?.status === 'pending' && <p>Request is stale. Review the new report/version and request a fresh activation review.</p>}
    {activation?.status === 'pending' && selfReview && <p>Four-eyes: author/requester cannot review its own activation. A different Demo reviewer must independently review; no real account role changes.</p>}
    <label className="campaign-checkbox"><input type="checkbox" checked={activeReview.read} disabled={pending || Boolean(unavailable) || selfReview || dirty || stale || proposalContextMismatch || activation?.status !== 'pending'} onChange={(event) => setReviewForm({ ...activeReview, read: event.target.checked })} /> I reviewed this exact content version, diff and regression</label>
    <label>Activation review reason (required; no secrets)<textarea aria-label="Activation review reason (required; no secrets)" rows={2} maxLength={1000} value={activeReview.reason} disabled={pending || Boolean(unavailable) || selfReview || dirty || stale || proposalContextMismatch || activation?.status !== 'pending'} onChange={(event) => setReviewForm({ ...activeReview, reason: event.target.value })} /></label>
    <div className="campaign-command-actions"><Button size="xs" disabled={cannotReview || !activeReview.read || Boolean(regressionIssue)} onClick={() => { void send('review_skill_activation', 'approved'); }}>Approve skill activation</Button><Button size="xs" variant="secondary" disabled={cannotReview} onClick={() => { void send('review_skill_activation', 'rejected'); }}>Reject skill activation</Button></div>
    {current?.activation && <p>Activation record: {current.activation.reviewedVersionId} · independent reviewer {current.activation.reviewerId} · audit {current.activation.auditRef} · simulation only</p>}
    <details><summary>Activation decision history</summary>{current?.activationHistory?.length ? current.activationHistory.map((review) => <p key={review.id}>{review.id} · {review.status} · reviewer {review.reviewerId} · {review.versionId} / revision {review.versionRevision} · {review.reasonSummary} · audit {review.auditRef}</p>) : <p>No decision records supplied.</p>}</details>
    <details><summary>Version diff / history</summary>{versions.map((version) => <p key={version.id}>v{version.version} · {version.status} · {version.authorId} · audit {version.auditRef}</p>)}{PLAYBOOK_SECTIONS.filter((section) => previous?.sections[section] !== sections[section]).map((section) => <article key={section}><strong>{section}</strong><p>Previous: {previous?.sections[section] ?? 'No prior version'}</p><p>Draft/current: {sections[section]}</p></article>)}</details>
    {pending && <p role="status">Awaiting scoped acknowledgement; no activation is assumed.</p>}
    {notice && <p role="status">{notice}</p>}
    {scope?.view === 'live' && result?.scopeKey === key && <p role="status" data-skill-status={result.status}>{result.status} · {result.simulated ? 'Simulated' : 'Recorded response'} — {result.message} · audit {result.auditRef ?? 'Unavailable'}</p>}
  </section>;
}
