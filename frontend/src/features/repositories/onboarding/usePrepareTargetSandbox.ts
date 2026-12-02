import {
  dispatchSandboxPreparing
} from '@/features/repositories/repositories.utils';
import {
  securityApi,
  type PrepareTargetSandboxResponseDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';

interface UsePrepareTargetSandboxProps {
  setPreparingSandbox: Dispatch<SetStateAction<boolean>>;
  setSubmitError: Dispatch<SetStateAction<string | null>>;
  setSandboxPrepResult: Dispatch<SetStateAction<PrepareTargetSandboxResponseDto | null>>;
  showToast: (message: string) => void;
}

export function usePrepareTargetSandbox({
  setPreparingSandbox,
  setSubmitError,
  setSandboxPrepResult,
  showToast,
}: UsePrepareTargetSandboxProps) {
  async function handlePrepareSandboxImage(forTargetId: string) {
    setPreparingSandbox(true);
    setSubmitError(null);
    dispatchSandboxPreparing(forTargetId, true);
    try {
      const res = await securityApi.prepareTargetSandbox(forTargetId);
      setSandboxPrepResult(res);
      showToast(
        res.skippedReason
          ? `Sandbox image skipped (${res.skippedReason}); using base image ${res.imageTag}`
          : res.cacheHit
            ? `Sandbox image cache hit: ${res.imageTag}`
            : `Built sandbox image ${res.imageTag} in ${(res.durationMs / 1000).toFixed(1)}s`,
      );
    } catch(err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to prepare sandbox image.',
      );
    } finally {
      dispatchSandboxPreparing(forTargetId, false);
      setPreparingSandbox(false);
    }
  }

  return { handlePrepareSandboxImage };
}
