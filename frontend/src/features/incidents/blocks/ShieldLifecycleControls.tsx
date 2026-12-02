import { useState } from 'react';
import type { ContainmentAction } from '@contracts/index';
import { shieldApi } from '@/shared/api/shieldApi';
import { Button } from '@/shared/ui/Button';
import { DateTimePicker } from '@/shared/ui/DateTimePicker';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useAppStore } from '@/store/useAppStore';

export function ShieldLifecycleControls({ action, merged, now, onChanged }: { action: ContainmentAction; merged: boolean; now: number; onChanged: () => void }) {
  const admin = useAppStore(s => s.authSession?.principal.roles.includes('org_admin') ?? false);
  const [mode, setMode] = useState<'renew' | 'deployment' | 'lift' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emergency, setEmergency] = useState(false);
  const active = action.status === 'active' && Date.parse(action.expiresAt) > now;
  const inputClass = 'af-capsule-input w-full min-w-0';
  const textareaClass = 'min-h-20 w-full min-w-0 resize-y rounded-2xl border border-[var(--border-input)] bg-[#17171d] px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/45 focus-visible:border-zinc-400';

  return <div className="min-w-0 space-y-3 text-xs">
    <p className="text-zinc-400">PR: {merged ? 'Merged — does not prove deployment' : 'Not confirmed merged'} · Deployment: {action.deployment ? 'Manually confirmed' : 'Not confirmed'}</p>
    {action.deployment && <div className="space-y-3 rounded-2xl border border-[var(--border-subtle-strong)] bg-[#121217] p-3.5">
      <h3 className="text-xs font-semibold text-zinc-100">Deployment confirmation</h3>
      <InlineAlert tone="info">Human attestation only — not automatically verified by AntFlow.</InlineAlert>
      <dl className="grid grid-cols-1 gap-3 text-[0.75rem] sm:grid-cols-2">
        <div className="min-w-0"><dt className="text-zinc-400">Environment</dt><dd className="break-words text-zinc-300">{action.deployment.environment}</dd></div>
        <div className="min-w-0"><dt className="text-zinc-400">Revision</dt><dd className="break-all font-mono text-zinc-300">{action.deployment.revision}</dd></div>
        <div className="min-w-0 sm:col-span-2"><dt className="text-zinc-400">Evidence</dt><dd className="break-all text-zinc-300">{action.deployment.evidence}</dd></div>
        <div className="min-w-0"><dt className="text-zinc-400">Confirmed by</dt><dd className="break-all font-mono text-zinc-300">{action.deployment.confirmedBy}</dd></div>
        <div><dt className="text-zinc-400">Confirmed at</dt><dd className="font-mono text-zinc-300">{new Date(action.deployment.confirmedAt).toLocaleString()}</dd></div>
        {action.deployment.note && <div className="min-w-0 sm:col-span-2"><dt className="text-zinc-400">Notes</dt><dd className="break-words text-zinc-300">{action.deployment.note}</dd></div>}
      </dl>
    </div>}
    {active && admin && <div className="flex flex-wrap gap-2">
      <Button variant="secondary" disabled={busy} onClick={() => { setMode('renew'); setError(null); }}>Renew Shield</Button>
      <Button variant="secondary" disabled={busy || !merged} onClick={() => { setMode('deployment'); setError(null); }}>Confirm deployment</Button>
      <Button variant="danger" disabled={busy} onClick={() => { setMode('lift'); setEmergency(false); setError(null); }}>Remove Shield</Button>
    </div>}
    {active && !admin && <p className="text-zinc-400">An organization admin must approve renewal or removal.</p>}
    {active && mode && <form key={`${action.id}:${mode}:${action.expiresAt}`} className="disclosure-enter space-y-3.5 rounded-2xl border border-[var(--border-subtle-strong)] bg-[#121217] p-4" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const value = (name: string) => String(fields.get(name) ?? '').trim();
      setBusy(true); setError(null);
      void (async () => {
        try {
          if (mode === 'renew') await shieldApi.renewContainment(action.id, { expectedExpiresAt: action.expiresAt, expiresAt: new Date(value('expiresAt')).toISOString(), reason: value('reason') });
          else if (mode === 'deployment') await shieldApi.confirmDeployment(action.id, { environment: value('environment'), revision: value('revision'), evidence: value('evidence'), note: value('note') });
          else await shieldApi.liftContainment(action.id, value('reason'), emergency);
          setMode(null); onChanged();
        } catch (err) { setError(err instanceof Error ? err.message : 'Action failed'); }
        finally { setBusy(false); }
      })();
    }}>
      <h3 className="border-b border-dashed border-[var(--border-subtle-strong)] pb-3 text-xs font-semibold text-zinc-100">
        {mode === 'renew' ? 'Renew Shield' : mode === 'deployment' ? 'Confirm deployment' : 'Remove Shield'}
      </h3>
      {mode === 'renew' ? <>
        <p className="text-[0.75rem] text-zinc-400">Approve an extension of this unchanged rule. Maximum: 7 days from now. Expired rules cannot be renewed.</p>
        <label className="block space-y-1"><span className="block text-[0.75rem] font-medium text-zinc-400">New expiry (local time)</span><DateTimePicker className={inputClass} name="expiresAt" required /></label>
        <label className="block space-y-1"><span className="block text-[0.75rem] font-medium text-zinc-400">Reason</span><textarea className={textareaClass} name="reason" required maxLength={500} /></label>
      </> : mode === 'deployment' ? <>
        <InlineAlert tone="info">This records your confirmation, not an automatic verification. Do not enter credentials or personal data.</InlineAlert>
        <label className="block space-y-1"><span className="block text-[0.75rem] font-medium text-zinc-400">Deployed environment</span><input className={inputClass} name="environment" required maxLength={100} /></label>
        <label className="block space-y-1"><span className="block text-[0.75rem] font-medium text-zinc-400">Deployed commit or version</span><input className={inputClass} name="revision" required maxLength={200} /></label>
        <label className="block space-y-1"><span className="block text-[0.75rem] font-medium text-zinc-400">Deployment evidence reference</span><input className={inputClass} name="evidence" required maxLength={1000} placeholder="CI/CD run reference" /></label>
        <label className="block space-y-1"><span className="block text-[0.75rem] font-medium text-zinc-400">Notes</span><textarea className={textareaClass} name="note" maxLength={500} /></label>
      </> : <>
        <InlineAlert tone="warning">Removing this rule stops its protection for {action.rule.method ?? 'ANY'} {action.rule.path}. Other rules are not removed.</InlineAlert>
        {!action.deployment && <InlineAlert tone="danger">Deployment is not confirmed. Removal is an emergency action and may expose the vulnerability.</InlineAlert>}
        <label className="flex items-start gap-2 text-xs text-zinc-200"><input className="mt-0.5 shrink-0 accent-zinc-200" type="checkbox" checked={emergency} onChange={e => setEmergency(e.target.checked)} /> Emergency removal (override deployment confirmation)</label>
        <label className="block space-y-1"><span className="block text-[0.75rem] font-medium text-zinc-400">Removal reason</span><textarea className={textareaClass} name="reason" required maxLength={500} /></label>
      </>}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setMode(null)}>Cancel</Button>
        <Button type="submit" variant={mode === 'lift' ? 'danger-solid' : 'primary'} disabled={busy || (mode === 'lift' && !action.deployment && !emergency)}>{busy ? 'Saving…' : mode === 'renew' ? 'Approve renewal' : mode === 'deployment' ? 'Record manual confirmation' : 'Confirm removal'}</Button>
      </div>
    </form>}
    {error && <InlineAlert tone="danger">{error}</InlineAlert>}
    <details className="border-t border-dashed border-[var(--border-subtle-strong)] pt-3 text-[0.75rem] text-zinc-400">
      <summary className="cursor-pointer font-medium text-zinc-400 hover:text-zinc-200">Shield history</summary>
      <ol className="mt-3 space-y-3">
        <li>Proposed · {new Date(action.createdAt).toLocaleString()}</li>
        {action.activatedAt && !action.history.some(e => e.kind === 'activated') && <li>Human-approved activation · {new Date(action.activatedAt).toLocaleString()}</li>}
        {action.history.map((entry, index) => <li key={`${entry.at}:${index}`} className="min-w-0 space-y-1 border-l border-zinc-800 pl-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="font-medium text-zinc-300">{entry.kind.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase())}</span>
            <time dateTime={entry.at} className="font-mono text-zinc-400">{new Date(entry.at).toLocaleString()}</time>
          </div>
          <p className="break-all font-mono text-zinc-400">{entry.actorId}</p>
          <p className="break-words text-zinc-400">{entry.note}</p>
        </li>)}
        {action.liftedAt && !action.history.some(e => e.kind === 'lifted') && <li>Removed by {action.liftedBy} · {action.liftReason}</li>}
      </ol>
    </details>
  </div>;
}
