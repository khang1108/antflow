import { useEffect, useState, type FormEvent } from 'react';
import { PauseCircle, PlayCircle } from 'lucide-react';
import {
  workersApi,
  type BackendCapabilityGrantRecord,
  type BackendWorkerDetailResponse,
  type ConnectorCapabilityDescriptorDto,
  type OrgPrincipalDto,
  type RestrictiveGrantInput,
} from '@/shared/api/workersApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';

interface WorkerGovernancePanelProps {
  detail: BackendWorkerDetailResponse;
  onChanged: (message: string) => Promise<void>;
}

const RESTRICTIVE_EFFECTS: RestrictiveGrantInput['effect'][] = ['deny', 'require_approval'];

const FIELD_CLASS =
  'h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600';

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
    <section className="space-y-4 rounded-lg border border-zinc-800 bg-[#111114] p-4">
      <div className="border-b border-zinc-800/80 pb-3">
        <h2 className="text-xs font-semibold text-zinc-100">Team Governance &amp; IAM</h2>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div className="space-y-4 text-xs">
        <div>
          <label className="mb-1 block text-[0.75rem] text-zinc-400" htmlFor="accountable-human">
            Accountable human
          </label>
          <div className="flex gap-2">
            <select
              id="accountable-human"
              value={humanId}
              onChange={(e) => setHumanId(e.target.value)}
              disabled={busy}
              className={FIELD_CLASS}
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
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void saveHuman()}
              disabled={busy || humanId === worker.accountableHumanId}
            >
              Save
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-zinc-800/70 pt-3">
          <div className="flex items-center gap-2">
            <span className="text-zinc-500">Lifecycle</span>
            <StatusPill status={worker.lifecycleState} subtle />
          </div>
          <Button
            variant={suspended ? 'primary' : 'danger'}
            size="xs"
            onClick={() => void toggleSuspension()}
            disabled={busy || !canToggle}
          >
            {suspended ? (
              <PlayCircle className="h-3.5 w-3.5" />
            ) : (
              <PauseCircle className="h-3.5 w-3.5" />
            )}
            {suspended ? 'Reactivate' : 'Suspend'}
          </Button>
        </div>

        <div className="space-y-2.5 border-t border-zinc-800/70 pt-3">
          <div className="text-[0.75rem] font-medium text-zinc-300">Active IAM Grants</div>
          {activeGrants.length === 0 ? (
            <p className="text-[0.75rem] text-zinc-500">No active grants.</p>
          ) : (
            <ul className="divide-y divide-zinc-800/70 rounded-md border border-zinc-800 bg-[#09090b]">
              {activeGrants.map((g) => (
                <li
                  key={g.id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="min-w-0 break-all font-mono text-[0.6875rem] text-zinc-300">
                    <span
                      className={
                        g.effect === 'deny'
                          ? 'text-rose-400'
                          : g.effect === 'require_approval'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }
                    >
                      {g.effect}
                    </span>{' '}
                    · {g.actionScope} · {g.resourceScope}
                  </span>
                  {g.effect === 'allow' ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void revokeAllowGrant(g)}
                      disabled={busy}
                    >
                      Revoke
                    </Button>
                  ) : (
                    <span className="shrink-0 text-[0.6875rem] text-zinc-500">Locked</span>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={(e) => void addGrant(e)} className="space-y-2 pt-2">
            <div className="text-[0.75rem] text-zinc-400">Add restriction (tighten only)</div>
            <select
              aria-label="Restriction effect"
              value={effect}
              onChange={(e) => setEffect(e.target.value as RestrictiveGrantInput['effect'])}
              disabled={busy}
              className={FIELD_CLASS}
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
              className={FIELD_CLASS}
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
              className={FIELD_CLASS}
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                disabled={busy || actionScope.trim().length < 3 || resourceScope.trim().length < 3}
              >
                Add restriction
              </Button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
