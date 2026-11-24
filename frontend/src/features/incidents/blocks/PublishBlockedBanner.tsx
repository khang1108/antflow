import { GitPullRequest, RefreshCw, Upload } from 'lucide-react';
import type { PublishBlock } from './publishBlock';

export function PublishBlockedBanner({
  block,
  busy,
  onResyncTarget,
  onRetryPublish,
}: {
  block: PublishBlock;
  busy: boolean;
  onResyncTarget: () => void;
  onRetryPublish: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
      <div className="flex items-start gap-2.5">
        <GitPullRequest className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <div>
          <div className="font-semibold text-amber-200">Publish blocked: the verified patch was not sent to GitHub</div>
          <div className="mt-0.5 text-amber-100/90">{block.reason}</div>
          <div className="mt-1 text-[11px] text-amber-200/70">
            The pipeline has stopped. Fix the cause (connect GitHub, declare <code>githubRepo</code> in the target
            manifest and re-sync it), then retry the publish step. The patch is not re-verified.
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onResyncTarget}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 font-medium text-amber-100 transition hover:bg-amber-400/20 disabled:opacity-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Re-sync target
        </button>
        <button
          type="button"
          onClick={onRetryPublish}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
        >
          <Upload className="h-3.5 w-3.5" />
          Retry publish
        </button>
      </div>
    </div>
  );
}
