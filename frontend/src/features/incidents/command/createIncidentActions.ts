import { openRepoConfigModal } from '@/features/repositories/repositories.utils';
import { incidentsApi } from '@/shared/api/incidentsApi';
import type { IncidentDetail } from "@contracts/index";
import type { Dispatch, SetStateAction } from 'react';
import { type PublishBlock } from "../blocks/publishBlock";

export function createIncidentActions(
  setActionError: Dispatch<SetStateAction<string | null>>,
  setBusyAction: Dispatch<SetStateAction<boolean>>,
  selectedIncidentId: string,
  loadDetail: (id: string) => Promise<void>,
  detail: IncidentDetail | undefined,
  setDismissedPublishReason: Dispatch<SetStateAction<string | null>>,
  publishBlock: PublishBlock | null,
  setActionNotice: Dispatch<SetStateAction<{ tone: "ok" | "error"; text: string; } | null>>,
  closeReason: string,
  setClosing: Dispatch<SetStateAction<boolean>>,
  setCloseReason: Dispatch<SetStateAction<string>>,
) {
  const handleRerun = async () => {
    setActionError(null);
    setBusyAction(true);
    try {
      await incidentsApi.rerun(selectedIncidentId);
      await loadDetail(selectedIncidentId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to re-run incident');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfigureTarget = () => {
    if (!detail) return;
    setDismissedPublishReason(publishBlock?.reason ?? null);
    openRepoConfigModal(detail.incident.targetId);
  };

  const handleRetryPublish = async () => {
    setBusyAction(true);
    try {
      const result = await incidentsApi.publish(selectedIncidentId);
      const reasons = result.failures.map((failure) => failure.reason);
      setDismissedPublishReason(reasons[0] ?? publishBlock?.reason ?? null);
      setActionNotice(
        reasons.length > 0
          ? { tone: 'error', text: `Publish failed: ${reasons.join('; ')}` }
          : { tone: 'ok', text: 'Publish done: a Draft PR was opened or an approval was requested.' },
      );
      await loadDetail(selectedIncidentId);
    } catch (err) {
      setDismissedPublishReason(publishBlock?.reason ?? null);
      setActionNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to retry publish' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeReason.trim()) return;
    setActionError(null);
    setBusyAction(true);
    try {
      await incidentsApi.close(selectedIncidentId, closeReason.trim());
      setClosing(false);
      setCloseReason('');
      await loadDetail(selectedIncidentId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to close incident');
    } finally {
      setBusyAction(false);
    }
  };
  return { handleConfigureTarget, handleRetryPublish, handleRerun, handleClose };
}
