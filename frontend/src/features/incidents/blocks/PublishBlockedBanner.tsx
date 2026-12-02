import { SlidersHorizontal, Upload } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import type { PublishBlock } from './publishBlock';

export function PublishBlockedBanner({
  block,
  busy,
  canConfigure = true,
  onConfigureTarget,
  onRetryPublish,
}: {
  block: PublishBlock;
  busy: boolean;
  canConfigure?: boolean;
  onConfigureTarget: () => void;
  onRetryPublish: () => void;
}) {
  return (
    <InlineAlert
      tone="warning"
      title="Publish blocked — verified patch was not sent to GitHub"
      actions={
        <>
          <Button
            variant="secondary"
            size="xs"
            onClick={onConfigureTarget}
            disabled={busy || !canConfigure}
            title={canConfigure ? undefined : 'org_admin required'}
          >
            <SlidersHorizontal className="h-3 w-3" />
            Configure Pipeline &amp; GitHub
          </Button>
          <Button variant="primary" size="xs" onClick={onRetryPublish} disabled={busy}>
            <Upload className="h-3 w-3" />
            Retry publish
          </Button>
        </>
      }
    >
      <p className="text-zinc-200">{block.reason}</p>
      <p className="mt-1 text-[0.75rem] text-zinc-400">
        Connect the GitHub App or configure <code className="font-mono text-zinc-300">githubRepo</code> in
        Pipeline &amp; .env, then retry publish. The verified patch is preserved.
      </p>
    </InlineAlert>
  );
}
