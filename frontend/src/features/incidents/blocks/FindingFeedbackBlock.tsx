import { useCallback, useEffect, useState } from 'react';
import { MessageSquareWarning } from 'lucide-react';
import {
  campaignsApi,
  type FindingFeedbackDto,
  type FindingFeedbackVerdict,
} from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { cn } from '@/shared/lib/cn';

const VERDICTS: Array<{ id: FindingFeedbackVerdict; label: string; needsNote: boolean }> = [
  { id: 'true_positive', label: 'True positive', needsNote: false },
  { id: 'false_positive', label: 'False positive', needsNote: true },
  { id: 'accepted_risk', label: 'Accepted risk', needsNote: true },
  { id: 'duplicate', label: 'Duplicate', needsNote: false },
];

const VERDICT_LABEL = Object.fromEntries(VERDICTS.map((v) => [v.id, v.label])) as Record<FindingFeedbackVerdict, string>;

interface FindingFeedbackBlockProps {
  incidentId: string;
  /** Terminal incidents still accept a verdict (it is recorded) but nothing is cancelled. */
  terminal: boolean;
  onRecorded: () => void;
}

/**
 * Design §10.1: the engineer's verdict on a confirmed finding. Any verdict other than "true
 * positive" stops an open incident on the backend (no Draft PR follows); every verdict is kept.
 */
export function FindingFeedbackBlock({ incidentId, terminal, onRecorded }: FindingFeedbackBlockProps) {
  const [history, setHistory] = useState<FindingFeedbackDto[]>([]);
  const [verdict, setVerdict] = useState<FindingFeedbackVerdict>('true_positive');
  const [note, setNote] = useState('');
  const [duplicateOf, setDuplicateOf] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await campaignsApi.listFeedback(incidentId);
      setHistory(res.feedback);
    } catch {
      setHistory([]);
    }
  }, [incidentId]);

  useEffect(() => {
    let cancelled = false;
    campaignsApi
      .listFeedback(incidentId)
      .then((res) => {
        if (!cancelled) setHistory(res.feedback);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [incidentId]);

  const selected = VERDICTS.find((v) => v.id === verdict)!;
  const canSubmit =
    !busy &&
    (!selected.needsNote || note.trim().length > 0) &&
    (verdict !== 'duplicate' || duplicateOf.trim().length > 0);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await campaignsApi.recordFeedback(incidentId, {
        verdict,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(verdict === 'duplicate' ? { duplicateOfIncidentId: duplicateOf.trim() } : {}),
      });
      setNote('');
      setDuplicateOf('');
      await load();
      onRecorded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record feedback');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="af-island p-5" data-testid="finding-feedback-block">
      <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
        <MessageSquareWarning className="h-3.5 w-3.5 text-amber-400" /> Engineer verdict
      </h2>
      <p className="mt-1 text-xs text-zinc-500">
        {terminal
          ? 'This incident is closed; a verdict is still recorded for the team’s finding history.'
          : 'False positive, accepted risk, or duplicate stops this incident here — no Draft PR is opened.'}{' '}
        A false positive also proposes a narrow suppression rule (this repository, class and route) that a second engineer must activate
        under Approvals, and adds a counterexample note to the repository's memory. Engineers only.
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {VERDICTS.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => setVerdict(v.id)}
            className={cn(
              'rounded-full border px-3 py-1 text-[0.75rem] transition-colors',
              verdict === v.id
                ? 'border-zinc-300 bg-zinc-100 text-zinc-950'
                : 'border-[#282830] bg-[#18181f] text-zinc-300 hover:border-zinc-500',
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      {verdict === 'duplicate' && (
        <input
          className="af-capsule-input mt-3 w-full"
          placeholder="Incident id this duplicates (inc_…)"
          value={duplicateOf}
          onChange={(e) => setDuplicateOf(e.target.value)}
        />
      )}
      <textarea
        className="mt-3 w-full rounded-2xl border border-[#282830] bg-[#14141a] p-3 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-400"
        rows={2}
        maxLength={2000}
        placeholder={selected.needsNote ? 'Why? (required)' : 'Note (optional)'}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {error && <InlineAlert tone="danger" className="mt-2">{error}</InlineAlert>}
      <div className="mt-2 flex justify-end">
        <Button size="xs" variant="primary" disabled={!canSubmit} onClick={() => void submit()}>
          {busy ? 'Recording…' : 'Record verdict'}
        </Button>
      </div>

      {history.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-dashed border-[#26262f] pt-3 text-[0.75rem] text-zinc-400">
          {history.map((f) => (
            <li key={f.id}>
              <span className="text-zinc-200">{VERDICT_LABEL[f.verdict]}</span>
              <span className="text-zinc-600"> · {new Date(f.createdAt).toLocaleString()}</span>
              {f.duplicateOfIncidentId && <span className="font-mono text-zinc-500"> → {f.duplicateOfIncidentId}</span>}
              {f.note && <span className="text-zinc-500"> — {f.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
