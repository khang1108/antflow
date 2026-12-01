import { useState } from 'react';
import { Boxes } from 'lucide-react';
import { MAX_SYSTEM_MEMBERS, systemsApi, type SystemDto, type SystemsListDto } from '@/shared/api/systemsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';

export function SystemBadge({ system, targetId }: { system: SystemDto | null; targetId: string }) {
  if (!system) return null;
  const member = system.members.find((m) => m.targetId === targetId);
  const label = system.members.length > 1 ? `system of ${system.members.length}` : 'system of one';
  return (
    <span
      className="rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400"
      title={`${system.systemId} (${system.origin})${system.error ? ` — ${system.error}` : ''}`}
      data-testid={`system-badge-${targetId}`}
    >
      {label}
      {member && ` · ${member.exposure}`}
      {system.error && ' · cannot run'}
    </span>
  );
}

/**
 * Design §14.3 / §14.10: systems are derived from the fleet graph (repos that call each other); an
 * org admin may split or merge them. Each line of the override is one system: comma-separated
 * repository ids. Repositories not listed keep their derived system.
 */
export function SystemsPanel({ data, reload, isOrgAdmin }: { data: SystemsListDto | null; reload: () => Promise<void>; isOrgAdmin: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startEdit = () => setEditing((data?.overrides.groups ?? []).map((g) => g.targetIds.join(', ')).join('\n'));

  const save = async () => {
    if (editing === null) return;
    const groups = editing
      .split('\n')
      .map((line) => line.split(',').map((id) => id.trim()).filter(Boolean))
      .filter((ids) => ids.length > 0)
      .map((targetIds) => ({ targetIds }));
    const tooBig = groups.find((g) => g.targetIds.length > MAX_SYSTEM_MEMBERS);
    if (tooBig) {
      setError(`A system holds at most ${MAX_SYSTEM_MEMBERS} repositories.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await systemsApi.putOverrides({ groups });
      setEditing(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the override');
    } finally {
      setBusy(false);
    }
  };

  if (!data) return null;
  return (
    <section className="af-island space-y-3 p-5" data-testid="systems-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <Boxes className="h-4 w-4 text-zinc-400" /> Systems
        </div>
        {isOrgAdmin && editing === null && (
          <Button size="xs" variant="secondary" onClick={startEdit}>
            Split / merge
          </Button>
        )}
      </div>
      <p className="text-[0.75rem] text-zinc-500">
        A campaign attacks a whole system: its repositories run together in one sandbox network. Derived from the fleet graph; an org admin can override it.
      </p>
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {editing !== null ? (
        <div className="space-y-2">
          <textarea
            className="af-capsule-input h-28 w-full font-mono text-[0.6875rem]"
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
            placeholder={'gateway, wallet, ledger\nreporting'}
            aria-label="System overrides"
          />
          <p className="text-[0.6875rem] text-zinc-500">One system per line, repository ids separated by commas. An empty box removes every override.</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={() => void save()} disabled={busy}>
              Save override
            </Button>
          </div>
        </div>
      ) : (
        <ul className="space-y-1.5 text-[0.75rem]">
          {data.systems.map((s) => (
            <li key={s.systemId} className="rounded-xl border border-[#26262f] px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-zinc-200">{s.members.map((m) => `${m.displayName} (${m.exposure})`).join(' · ')}</span>
                <span className="font-mono text-[0.6875rem] text-zinc-500">
                  {s.systemId} · {s.origin}
                </span>
              </div>
              {s.links.length > 0 && (
                <p className="mt-0.5 text-[0.6875rem] text-zinc-500">
                  {s.links.map((l) => `${l.producerTargetId} → ${l.consumerTargetId} (${l.protocol}${l.trustGap ? ', trust gap' : ''})`).join('; ')}
                </p>
              )}
              {s.error && <p className="mt-0.5 text-[0.6875rem] text-amber-300/80">{s.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
