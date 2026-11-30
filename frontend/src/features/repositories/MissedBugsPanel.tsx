import { useEffect, useState } from 'react';
import { Bug } from 'lucide-react';
import { campaignsApi, type MissedBugReportDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useWorkforceStore } from '@/store/useWorkforceStore';

const INPUT = 'w-full rounded-xl border border-[#26262f] bg-[#0f0f14] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600';

/**
 * Design §10 row 1 / §10.2 trigger 2: report a bug the red-team campaigns missed on this target.
 * It is kept as eval data and wakes skill-improver, which can only propose a skill version.
 */
export function MissedBugsPanel({ targetId }: { targetId: string }) {
  const isOrgAdmin = useWorkforceStore((s) => (s.authSession?.principal.roles ?? []).includes('org_admin'));
  const [reports, setReports] = useState<MissedBugReportDto[]>([]);
  const [title, setTitle] = useState('');
  const [vulnClass, setVulnClass] = useState('');
  const [route, setRoute] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    campaignsApi
      .listMissedBugs(targetId)
      .then((res) => {
        if (!cancelled) setReports(res.missedBugs);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [targetId]);

  const valid = title.trim().length >= 3 && vulnClass.trim().length >= 2 && description.trim().length >= 20;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const created = await campaignsApi.reportMissedBug(targetId, {
        title: title.trim(),
        vulnClass: vulnClass.trim(),
        ...(route.trim() ? { route: route.trim() } : {}),
        description: description.trim(),
      });
      setReports((prev) => [created, ...prev]);
      setTitle('');
      setVulnClass('');
      setRoute('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not report the missed bug');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="af-island p-5" data-testid="missed-bugs-panel">
      <div className="mb-3 flex items-center gap-2 border-b border-dashed border-[#26262f] pb-3 text-xs font-semibold text-zinc-100">
        <Bug className="h-3.5 w-3.5 text-amber-300" />
        Bugs the team missed ({reports.length})
      </div>
      {error && <InlineAlert tone="danger" className="mb-3">{error}</InlineAlert>}
      {isOrgAdmin && (
        <div className="mb-3 grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            <input className={INPUT} placeholder="Title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            <input className={INPUT} placeholder="Class (e.g. BOLA, race)" value={vulnClass} maxLength={80} onChange={(e) => setVulnClass(e.target.value)} />
          </div>
          <input className={INPUT} placeholder="Route (optional, e.g. POST /wallets/:id/refund)" value={route} maxLength={300} onChange={(e) => setRoute(e.target.value)} />
          <textarea
            className={`${INPUT} min-h-20`}
            placeholder="How it is exploited and why it matters (no credentials)"
            value={description}
            maxLength={4000}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="flex justify-end">
            <Button variant="primary" size="xs" disabled={!valid || busy} onClick={() => void submit()}>
              Report missed bug
            </Button>
          </div>
        </div>
      )}
      <ul className="space-y-1.5">
        {reports.map((r) => (
          <li key={r.id} className="rounded-xl border border-[#26262f] px-3 py-2 text-[0.75rem]">
            <div className="text-zinc-100">
              {r.title} <span className="text-zinc-500">· {r.vulnClass}{r.route ? ` · ${r.route}` : ''}</span>
            </div>
            <p className="mt-0.5 line-clamp-2 text-zinc-400">{r.description}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
