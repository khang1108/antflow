import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import type { Attention } from '../../model/campaignTrace';

const TONE: Record<NonNullable<Attention>['tone'], string> = {
  muted: 'text-zinc-500',
  warn: 'text-amber-300/80',
  bad: 'text-rose-300/80',
  good: 'text-emerald-300/90',
};

/** Status as a plain word, coloured only when it needs attention. Renders nothing for a normal finish. */
export function AttentionText({ attention, className }: { attention: Attention; className?: string }) {
  if (!attention) return null;
  return (
    <span className={cn('whitespace-nowrap', TONE[attention.tone], attention.label === 'running' && 'trace-breathe', className)}>
      {attention.label}
    </span>
  );
}

/** One titled block of the inspector, separated from the previous one by a hairline. */
export function InspectorBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-[#202028] py-3 first:border-t-0 first:pt-0">
      <h4 className="mb-2 text-[0.6875rem] font-medium tracking-wide text-zinc-500">{title}</h4>
      {children}
    </section>
  );
}

export function KeyValues({ rows }: { rows: readonly (readonly [string, ReactNode] | false | null | undefined)[] }) {
  return (
    <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[0.75rem]">
      {rows.filter((row): row is readonly [string, ReactNode] => Boolean(row)).map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-zinc-500">{key}</dt>
          <dd className="min-w-0 break-words text-zinc-200">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[0.6875rem] text-zinc-300">{children}</span>;
}

export function Json({ value }: { value: unknown }) {
  return (
    <pre className="max-h-56 overflow-auto rounded-lg bg-[#0e0e12] p-2 font-mono text-[0.625rem] leading-relaxed text-zinc-400">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** A quiet inline link that selects another trace node. */
export function NodeLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-left text-zinc-200 underline decoration-zinc-700 underline-offset-2 hover:decoration-zinc-400">
      {children}
    </button>
  );
}
