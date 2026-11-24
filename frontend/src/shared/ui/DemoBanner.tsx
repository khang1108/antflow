import { FlaskConical } from 'lucide-react';

export function DemoBanner() {
  return (
    <div className="mb-5 flex items-center gap-2.5 rounded-lg border border-zinc-800 border-l-2 border-l-amber-400 bg-[#111114] px-3.5 py-2.5 text-xs text-zinc-400">
      <FlaskConical className="h-3.5 w-3.5 shrink-0 text-amber-400" />
      <span>
        <strong className="font-medium text-zinc-200">Local preview mode.</strong> Running on local
        sample state; remote integrations are{' '}
        <code className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[0.75rem] text-zinc-300">
          not_connected
        </code>
        .
      </span>
    </div>
  );
}
