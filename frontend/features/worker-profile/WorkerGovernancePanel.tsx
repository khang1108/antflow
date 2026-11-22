import { useEffect, useState, type FormEvent } from 'react';
import { PauseCircle, PlayCircle, ShieldMinus } from 'lucide-react';
import {
  workersApi,
  type BackendCapabilityGrantRecord,
  type BackendWorkerDetailResponse,
  type ConnectorCapabilityDescriptorDto,
  type OrgPrincipalDto,
  type RestrictiveGrantInput,
} from '@/shared/api/workersApi';

interface WorkerGovernancePanelProps {
  detail: BackendWorkerDetailResponse;
  /** Reload backend detail (and the shared worker list) after a governance change. */
  onChanged: (message: string) => Promise<void>;
}

const RESTRICTIVE_EFFECTS: RestrictiveGrantInput['effect'][] = ['deny', 'require_approval'];

const fieldClass =
  'w-full rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa] placeholder:text-[#5c708f] focus:border-[#7c66dc] focus:outline-none';
const buttonClass =
  'inline-flex items-center gap-1.5 rounded-lg border border-[#2b3b55] bg-[#121e34] px-2.5 py-1.5 text-[11px] font-semibold text-[#d4e0f2] hover:border-[#41577a] hover:text-white disabled:opacity-50';

/**
 * Governance for a fixed response-team worker: accountable human, suspend/reactivate and
 * IAM tightening. New grants can only restrict (deny / require_approval); the backend still
 * enforces the real authorization rules.
 */
export function WorkerGovernancePanel({ detail, onChanged }: WorkerGovernancePanelProps) {
  const { worker } = detail;
  const [principals, setPrincipals] = useState<OrgPrincipalDto[]>([]);
  const [catalog, setCatalog] = useState<ConnectorCapabilityDescriptorDto[]>([]);
  const [humanId, setHumanId] = useState(worker.accountableHumanId);
  const [effect, setEffect] = useState<RestrictiveGrantInput['effect']>('require_approval');
  const [actionScope, setActionScope] = useState('');
  const [resourceScope, setResourceScope] = useState('*');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void workersApi
      .listPrincipals()
      .then((res) => {
        if (active) setPrincipals(res.principals);
      })
      .catch(() => undefined);
    void workersApi
      .getCapabilityCatalog()
      .then((res) => {
        if (active) setCatalog(res.capabilities);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const run = async (action: () => Promise<unknown>, message: string) => {
    setError(null);
    setBusy(true);
    try {
      await action();
      await onChanged(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Governance change failed.');
    } finally {
      setBusy(false);
    }
  };

  const suspended = worker.lifecycleState === 'suspended';
  const canToggle = worker.lifecycleState === 'active' || suspended;
  const activeGrants = detail.grants.filter((g) => !g.revokedAt);

  const toggleSuspension = () =>
    run(
      () =>
        workersApi.transitionLifecycle(worker.id, {
          expectedVersion: worker.version,
          nextState: suspended ? 'active' : 'suspended',
          reason: suspended ? 'Reactivated from response team page' : 'Suspended from response team page',
        }),
      suspended ? 'Worker reactivated.' : 'Worker suspended.',
    );

  const saveHuman = () =>
    run(
      () =>
        workersApi.updateWorkerProfile(worker.id, {
          expectedVersion: worker.version,
          accountableHumanId: humanId,
        }),
      'Accountable human updated.',
    );

  // Revoking deny / require_approval would loosen IAM, so only allow grants may be revoked here.
  const revokeAllowGrant = (grant: BackendCapabilityGrantRecord) => {
    if (grant.effect !== 'allow') return Promise.resolve();
    return run(() => workersApi.revokeGrant(worker.id, grant.id), 'Grant revoked.');
  };

  const addGrant = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      await workersApi.addRestrictiveGrant(worker.id, { effect, actionScope, resourceScope });
      setActionScope('');
    }, 'Restriction added.');
  };

  return (
    <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
      <h3 className="mb-3 text-[15px] font-semibold text-[#edf3ff]">Team governance</h3>

      {error && (
        <div className="mb-3 rounded-lg border border-[#5f3947] bg-[#3a2430] px-3 py-2 text-xs text-[#ffc2c8]">
          {error}
        </div>
      )}

      <div className="space-y-4 text-[11px]">
        <div>
          <label className="mb-1 block text-[#8192aa]" htmlFor="accountable-human">
            Accountable human
          </label>
          <div className="flex gap-2">
            <select
              id="accountable-human"
              value={humanId}
              onChange={(e) => setHumanId(e.target.value)}
              disabled={busy}
              className={fieldClass}
            >
              {principals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName} ({p.email})
                </option>
              ))}
              {!principals.some((p) => p.id === worker.accountableHumanId) && (
                <option value={worker.accountableHumanId}>{worker.accountableHumanId}</option>
              )}
            </select>
            <button
              type="button"
              onClick={() => void saveHuman()}
              disabled={busy || humanId === worker.accountableHumanId}
              className={buttonClass}
            >
              Save
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[#1c2a42] pt-3">
          <span className="text-[#8192aa]">Lifecycle: {worker.lifecycleState}</span>
          <button
            type="button"
            onClick={() => void toggleSuspension()}
            disabled={busy || !canToggle}
            className={buttonClass}
          >
            {suspended ? (
              <PlayCircle className="h-3.5 w-3.5" />
            ) : (
              <PauseCircle className="h-3.5 w-3.5" />
            )}
            {suspended ? 'Reactivate' : 'Suspend'}
          </button>
        </div>

        <div className="border-t border-[#1c2a42] pt-3">
          <div className="mb-2 flex items-center gap-1.5 font-semibold text-[#e1eafd]">
            <ShieldMinus className="h-3.5 w-3.5 text-[#9f8cff]" />
            IAM grants
          </div>
          {activeGrants.length === 0 ? (
            <p className="text-[#8898b3]">No active grants.</p>
          ) : (
            <ul className="space-y-1.5">
              {activeGrants.map((g) => (
                <li
                  key={g.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#1c2a42] bg-[#111c2f] px-2.5 py-1.5"
                >
                  <span className="min-w-0 break-all font-mono text-[10px] text-[#c4cafa]">
                    {g.effect} · {g.actionScope} · {g.resourceScope}
                  </span>
                  {g.effect === 'allow' ? (
                    <button
                      type="button"
                      onClick={() => void revokeAllowGrant(g)}
                      disabled={busy}
                      className={buttonClass}
                    >
                      Revoke
                    </button>
                  ) : (
                    <span className="text-[10px] text-[#72849f]">
                      Restriction — cannot be removed here
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={(e) => void addGrant(e)} className="mt-3 space-y-2">
            <div className="text-[#8192aa]">Add restriction (tighten only)</div>
            <select
              aria-label="Restriction effect"
              value={effect}
              onChange={(e) => setEffect(e.target.value as RestrictiveGrantInput['effect'])}
              disabled={busy}
              className={fieldClass}
            >
              {RESTRICTIVE_EFFECTS.map((value) => (
                <option key={value} value={value}>
                  {value === 'deny' ? 'Deny' : 'Require approval'}
                </option>
              ))}
            </select>
            <input
              aria-label="Action scope"
              list="capability-action-scopes"
              value={actionScope}
              onChange={(e) => setActionScope(e.target.value)}
              placeholder="Action scope, e.g. sandbox:exec:run"
              disabled={busy}
              className={fieldClass}
            />
            <datalist id="capability-action-scopes">
              {catalog.map((c) => (
                <option key={`${c.connectorId}:${c.actionScope}`} value={c.actionScope}>
                  {c.label}
                </option>
              ))}
            </datalist>
            <input
              aria-label="Resource scope"
              value={resourceScope}
              onChange={(e) => setResourceScope(e.target.value)}
              placeholder="Resource scope"
              disabled={busy}
              className={fieldClass}
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || actionScope.trim().length < 3 || resourceScope.trim().length < 3}
                className={buttonClass}
              >
                Add restriction
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
