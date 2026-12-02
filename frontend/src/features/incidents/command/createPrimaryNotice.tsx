import type { IncidentShieldState } from '@/features/incidents/blocks/useIncidentShield';
import type { CommandTab } from '@/features/incidents/command/incidentCommandState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import type { Dispatch, SetStateAction } from 'react';
import { type PublishBlock } from "../blocks/publishBlock";
import { PublishBlockedBanner } from "../blocks/PublishBlockedBanner";

export function createPrimaryNotice(
  status: "received" | "triaging" | "not_affected" | "not_reachable" | "unsupported_runtime" | "exploiting" | "not_exploitable" | "inconclusive" | "contained_remediating" | "rolling_out" | "awaiting_approval" | "pr_opened" | "escalated" | "resolved" | "failed" | "cancelled" | undefined,
  error: string | null,
  actionError: string | null,
  showPublishBanner: boolean,
  publishBlock: PublishBlock | null,
  isTerminal: boolean,
  busyAction: boolean,
  isOrgAdmin: boolean,
  handleConfigureTarget: () => void,
  handleRetryPublish: () => Promise<void>,
  shield: IncidentShieldState | null,
  activeTab: CommandTab,
  setActiveTab: Dispatch<SetStateAction<CommandTab>>,
  actionNotice: { tone: "ok" | "error"; text: string; } | null,
  visibleCostError: string | null,
) {
  const renderPrimaryNotice = () => {
    if (status === 'failed') {
      return (
        <InlineAlert tone="warning" title="Incident failed (final)">
          Stopped on an environment error (Docker, LLM, or GitHub). Fix the cause, then re-import
          the advisory from Signal Sources to open a new incident.
        </InlineAlert>
      );
    }
    if (error || actionError) {
      return <InlineAlert tone="danger">{actionError ?? error}</InlineAlert>;
    }
    if (showPublishBanner && publishBlock && !isTerminal) {
      return (
        <PublishBlockedBanner
          block={publishBlock}
          busy={busyAction}
          canConfigure={isOrgAdmin}
          onConfigureTarget={handleConfigureTarget}
          onRetryPublish={() => void handleRetryPublish()}
        />
      );
    }
    if (shield?.actions.some((a) => a.status === 'pending_approval') && activeTab !== 'shield') {
      return (
        <InlineAlert tone="warning" title="Containment waiting for your approval">
          AntFlow proposed a gateway block rule from the confirmed exploit. Nothing is blocked until a human approves it.{' '}
          <button type="button" className="underline" onClick={() => setActiveTab('shield')}>Review it</button>
        </InlineAlert>
      );
    }
    if (actionNotice) {
      return (
        <InlineAlert tone={actionNotice.tone === 'ok' ? 'success' : 'danger'}>
          {actionNotice.text}
        </InlineAlert>
      );
    }
    if (visibleCostError) {
      return (
        <InlineAlert tone="warning">
          Cost summary unavailable: {visibleCostError}
        </InlineAlert>
      );
    }
    return null;
  };
  return { renderPrimaryNotice };
}
