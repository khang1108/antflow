import type { EnvironmentProposalStateDto } from '@/shared/api/security/environmentTypes';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';

interface EnvironmentStatusBadgeProps {
  targetId: string;
  proposal?: EnvironmentProposalStateDto | null;
  onInspect?: () => void;
}

const BASE_PILL_CLASS =
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem]';

function sanitizeLogSnippet(raw: string | null): string {
  if (!raw) return '';
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 27 && raw[i + 1] === '[') {
      i += 2;
      while (i < raw.length) {
        const seqCode = raw.charCodeAt(i);
        if (seqCode >= 64 && seqCode <= 126) break;
        i += 1;
      }
      continue;
    }
    if (code === 9 || code === 10 || code === 13) {
      out += ' ';
    } else if (code >= 32 && code !== 127) {
      out += raw[i] ?? '';
    }
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, 160);
}

function buildFailedTitle(
  lastStage: EnvironmentProposalStateDto['lastStage'],
  lastLog: string | null,
): string {
  const snippet = sanitizeLogSnippet(lastLog);
  if (lastStage && snippet) return `${lastStage}: ${snippet}`;
  if (lastStage) return `Stage: ${lastStage}`;
  return snippet || 'Environment setup failed';
}

export function EnvironmentStatusBadge({
  targetId,
  proposal,
  onInspect,
}: EnvironmentStatusBadgeProps) {
  if (!proposal || proposal.status === 'applied') return null;

  if (proposal.status === 'running') {
    return (
      <span
        data-testid={`env-status-${targetId}`}
        className={`${BASE_PILL_CLASS} border-sky-400/25 bg-sky-400/10 text-sky-300`}
      >
        <Loader2 aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin" />
        Setting up environment…
      </span>
    );
  }

  if (proposal.status === 'ready') {
    return (
      <button
        type="button"
        data-testid={`env-status-${targetId}`}
        onClick={onInspect}
        className={`${BASE_PILL_CLASS} cursor-pointer border-emerald-400/25 bg-emerald-400/10 text-emerald-300 transition-colors hover:border-emerald-400/45 hover:bg-emerald-400/15 focus-visible:outline-2 focus-visible:outline-sky-400`}
      >
        <CheckCircle2 aria-hidden="true" className="h-3 w-3 shrink-0" />
        Environment ready to review
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid={`env-status-${targetId}`}
      title={buildFailedTitle(proposal.lastStage, proposal.lastLog)}
      onClick={onInspect}
      className={`${BASE_PILL_CLASS} cursor-pointer border-rose-400/25 bg-rose-400/10 text-rose-300 transition-colors hover:border-rose-400/45 hover:bg-rose-400/15 focus-visible:outline-2 focus-visible:outline-sky-400`}
    >
      <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />
      Environment needs a human
    </button>
  );
}
