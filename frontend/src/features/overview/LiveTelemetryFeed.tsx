import { useEffect, useMemo, useState } from 'react';
import { Radio } from 'lucide-react';
import type { TelemetryLiveFeedItem } from '@/shared/api/telemetryApi';
import { formatRelativeTime } from './telemetryFormatters';

interface LiveTelemetryFeedProps {
  items: TelemetryLiveFeedItem[];
  onOpenIncident: (incidentId: string) => void;
}

type FeedFilter = 'all' | 'adversarial' | 'gateway_canary' | 'iam_governance';

const FILTER_CHIPS: ReadonlyArray<{ id: FeedFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'adversarial', label: 'Red ↔ Blue' },
  { id: 'gateway_canary', label: 'Gateway & Canary' },
  { id: 'iam_governance', label: 'IAM & Governance' },
];

const TONE_DOT: Record<TelemetryLiveFeedItem['tone'], string> = {
  neutral: 'bg-zinc-400',
  success: 'bg-emerald-400',
  warning: 'bg-amber-400',
  danger: 'bg-rose-400',
};

const CATEGORY_LABEL: Record<TelemetryLiveFeedItem['category'], string> = {
  adversarial: 'Red ↔ Blue',
  gateway_canary: 'Gateway & Canary',
  iam_governance: 'IAM & Governance',
  pipeline: 'Pipeline',
};

export function LiveTelemetryFeed({ items, onOpenIncident }: LiveTelemetryFeedProps) {
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [nowMs, setNowMs] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((item) => item.category === filter);
  }, [filter, items]);

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#161826] via-[#131521] to-[#10111a] shadow-[0_12px_32px_-16px_rgba(0,0,0,0.7)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-white">
            <Radio className="h-4 w-4 text-emerald-400" />
            Live Security Telemetry Feed
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Chronological stream of Red ↔ Blue rounds, gateway events, and IAM governance actions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter telemetry feed">
          {FILTER_CHIPS.map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(chip.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-indigo-400/40 bg-indigo-500/15 text-white'
                    : 'border-white/[0.08] bg-[#1a1c29]/70 text-slate-400 hover:border-white/20 hover:text-slate-200'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-5 py-8 text-center text-xs text-slate-400">
          No telemetry events match this filter in the current window.
        </div>
      ) : (
        <div className="max-h-96 divide-y divide-white/[0.05] overflow-y-auto">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="flex items-start justify-between gap-3 px-5 py-3.5"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE_DOT[item.tone]}`}
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-slate-200">{item.actorLabel}</span>
                    <span className="rounded-md bg-white/[0.06] px-1.5 py-0.25 text-[0.68rem] text-slate-300">
                      {CATEGORY_LABEL[item.category]}
                    </span>
                    {item.targetId && (
                      <span className="font-mono text-slate-400">{item.targetId}</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-100">{item.headline}</div>
                  {item.detail && (
                    <div className="break-words text-[0.72rem] text-slate-400">{item.detail}</div>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="font-mono text-[0.72rem] text-slate-400 tabular-nums">
                  {formatRelativeTime(item.occurredAt, nowMs)}
                </span>
                {item.incidentId && (
                  <button
                    type="button"
                    onClick={() => onOpenIncident(item.incidentId!)}
                    className="text-xs font-medium text-indigo-300 hover:text-indigo-200 hover:underline"
                  >
                    Inspect
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
