import { useCallback, useEffect, useState } from 'react';
import { BookCheck, Filter } from 'lucide-react';
import {
  campaignsApi,
  type ActivationRequestDto,
  type SuppressionRuleDto,
} from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { errorMessage, useEngineerRole } from '../campaigns/useEngineerRole';

const SUBJECT_LABEL: Record<ActivationRequestDto['subjectKind'], string> = {
  playbook_version: 'Playbook version',
  skill_version: 'Skill version',
  suppression_rule: 'Suppression rule',
};

/**
 * Design §10.1 four-eyes: a learned artifact (playbook version, skill version, suppression rule)
 * becomes active only when someone other than its human proposer approves it. The backend
 * enforces this; the button is hidden here only as a courtesy.
 */
export function LearnedArtifactApprovals() {
  const isEngineer = useEngineerRole();
  const myId = useWorkforceStore((s) => s.authSession?.principal.id ?? null);
  const [requests, setRequests] = useState<ActivationRequestDto[]>([]);
  const [rules, setRules] = useState<SuppressionRuleDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, s] = await Promise.all([campaignsApi.listActivationRequests(), campaignsApi.listSuppressionRules()]);
      setRequests(a.activationRequests);
      setRules(s.suppressionRules);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load activation requests'));
    }
  }, []);

  useEffect(() => {
    // Deferred so no state is set synchronously inside the effect.
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const pending = requests.filter((r) => r.status === 'pending');
  const history = requests.filter((r) => r.status !== 'pending').slice(0, 20);

  return (
    <div className="space-y-4">
      <section className="af-island space-y-3 p-5" data-testid="activation-requests">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <BookCheck className="h-4 w-4 text-zinc-400" /> Learned artifacts awaiting a second engineer
        </div>
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        <ul className="space-y-2">
          {pending.map((r) => {
            const own = r.proposedByKind === 'human' && r.proposedBy === myId;
            const rule = r.subjectKind === 'suppression_rule' ? ruleById.get(r.subjectId) : undefined;
            return (
              <li key={r.id} className="rounded-2xl border border-[#26262f] bg-[#14141a] p-3 text-[0.75rem]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-zinc-100">
                      {SUBJECT_LABEL[r.subjectKind]} <span className="font-mono text-zinc-400">{r.subjectId}</span>
                    </p>
                    <p className="mt-0.5 text-[0.6875rem] text-zinc-500">
                      proposed by {r.proposedByKind === 'agent' ? `agent ${r.proposedBy}` : r.proposedBy} · expires {new Date(r.expiresAt).toLocaleDateString()}
                      {r.subjectKind === 'playbook_version' && ' · regression: not available'}
                    </p>
                    {rule && (
                      <p className="mt-1 text-[0.6875rem] text-zinc-300">
                        Suppress <span className="font-mono">{rule.vulnClass}</span> on <span className="font-mono">{rule.targetId}</span>
                        {rule.pathPattern && (
                          <>
                            {' '}
                            at <span className="font-mono">{`${rule.method ?? ''} ${rule.pathPattern}`.trim()}</span>
                          </>
                        )}{' '}
                        — {rule.reason}
                      </p>
                    )}
                  </div>
                  {isEngineer && (
                    <div className="flex gap-1.5">
                      {own ? (
                        <span className="text-[0.6875rem] text-zinc-500">You proposed this; another engineer must decide.</span>
                      ) : (
                        <>
                          <Button size="xs" variant="primary" disabled={busy} onClick={() => void act(() => campaignsApi.decideActivation(r.id, 'approved'))}>
                            Activate
                          </Button>
                          <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(() => campaignsApi.decideActivation(r.id, 'rejected'))}>
                            Reject
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
          {pending.length === 0 && <li className="text-[0.75rem] text-zinc-600">Nothing awaiting activation.</li>}
        </ul>
        {history.length > 0 && (
          <details className="text-[0.6875rem] text-zinc-500">
            <summary className="cursor-pointer">Recent decisions ({history.length})</summary>
            <ul className="mt-1 space-y-0.5">
              {history.map((r) => (
                <li key={r.id}>
                  {SUBJECT_LABEL[r.subjectKind]} <span className="font-mono">{r.subjectId}</span> · {r.status}
                  {r.decidedBy && ` by ${r.decidedBy}`}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="af-island space-y-3 p-5" data-testid="suppression-rules">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <Filter className="h-4 w-4 text-zinc-400" /> Suppression rules
        </div>
        <p className="text-[0.75rem] text-zinc-500">
          Proposed when an engineer marks a finding a false positive. An active rule rejects a matching candidate before the judge runs.
        </p>
        <ul className="space-y-1.5 text-[0.75rem]">
          {rules.map((rule) => (
            <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#26262f] px-3 py-2">
              <span className="text-zinc-300">
                <span className="font-mono">{rule.vulnClass}</span> on <span className="font-mono">{rule.targetId}</span>
                {rule.pathPattern && <span className="font-mono"> {`${rule.method ?? ''} ${rule.pathPattern}`.trim()}</span>}
                <span className="text-zinc-500"> — {rule.reason}</span>
              </span>
              <span className="flex items-center gap-2">
                <StatusPill status={rule.status === 'proposed' ? 'pending' : rule.status} subtle />
                {isEngineer && rule.status === 'active' && (
                  <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(() => campaignsApi.revokeSuppressionRule(rule.id))}>
                    Revoke
                  </Button>
                )}
              </span>
            </li>
          ))}
          {rules.length === 0 && <li className="text-zinc-600">No suppression rules.</li>}
        </ul>
      </section>
    </div>
  );
}
