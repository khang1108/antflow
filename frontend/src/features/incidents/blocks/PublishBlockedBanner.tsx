import { RefreshCw, Upload } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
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
    <InlineAlert
      tone="warning"
      title="Publish blocked — verified patch was not sent to GitHub"
      actions={
        <>
          <Button variant="secondary" size="xs" onClick={onResyncTarget} disabled={busy}>
            <RefreshCw className="h-3 w-3" />
            Re-sync target
          </Button>
          <Button variant="primary" size="xs" onClick={onRetryPublish} disabled={busy}>
            <Upload className="h-3 w-3" />
            Retry publish
          </Button>
        </>
      }
    >
      <p className="text-zinc-200">{block.reason}</p>
      <p className="mt-1 text-[0.75rem] text-zinc-500">
        Connect GitHub or declare <code className="font-mono text-zinc-300">githubRepo</code> in
        the target manifest and re-sync, then retry publish. The patch is not re-verified.
      </p>
    </InlineAlert>
  );
}
