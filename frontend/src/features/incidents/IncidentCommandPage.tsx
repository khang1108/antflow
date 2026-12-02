import type { CommandTab } from '@/features/incidents/command/incidentCommandState';
import { type IncidentCostResponse, type IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { useAppStore } from '@/store/useAppStore';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useEffect, useState } from 'react';
import { parseAgentTraces } from './blocks/agentTrace';
import { type PublishBlock } from './blocks/publishBlock';
import { useIncidentShield } from './blocks/useIncidentShield';
import { CloseIncidentForm } from "./command/CloseIncidentForm";
import { createIncidentActions } from "./command/createIncidentActions";
import { createPrimaryNotice } from "./command/createPrimaryNotice";
import { getActiveThinking } from "./command/getActiveThinking";
import { IncidentCommandContent } from "./command/IncidentCommandContent";
import { IncidentCommandHeader } from "./command/IncidentCommandHeader";
import { EMPTY_EVENTS, TERMINAL_STATUSES } from "./command/incidentCommandState";
import { IncidentCommandTabs } from "./command/IncidentCommandTabs";
import { NoIncidentSelected } from "./command/NoIncidentSelected";
import { useIncidentStream } from "./command/useIncidentStream";

export function IncidentCommandPage() {
  const selectedIncidentId = useIncidentsStore((s) => s.selectedIncidentId);
  const byId = useIncidentsStore((s) => s.byId);
  const loadingDetail = useIncidentsStore((s) => s.loadingDetail);
  const error = useIncidentsStore((s) => s.error);
  const loadDetail = useIncidentsStore((s) => s.loadDetail);
  const applyEvent = useIncidentsStore((s) => s.applyEvent);
  const setRoute = useAppStore((s) => s.setRoute);
  const openCampaign = useAppStore((s) => s.openCampaign);
  const isOrgAdmin = useAppStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );

  const [activeTab, setActiveTab] = useState<CommandTab>('summary');
  const [liveFeed, setLiveFeed] = useState<{
    incidentId: string;
    events: IncidentStreamEvent[];
    traces: IncidentStreamEvent[];
    publishBlock: PublishBlock | null;
  }>({
    incidentId: '',
    events: [],
    traces: [],
    publishBlock: null,
  });

  const liveEvents = liveFeed.incidentId === selectedIncidentId ? liveFeed.events : EMPTY_EVENTS;
  const agentTraces = parseAgentTraces(liveFeed.incidentId === selectedIncidentId ? liveFeed.traces : EMPTY_EVENTS);
  const publishBlock = liveFeed.incidentId === selectedIncidentId ? liveFeed.publishBlock : null;
  const [actionNotice, setActionNotice] = useState<{ tone: 'ok' | 'error'; text: string; } | null>(null);
  const [dismissedPublishReason, setDismissedPublishReason] = useState<string | null>(null);
  const showPublishBanner = publishBlock !== null && publishBlock.reason !== dismissedPublishReason;

  useEffect(() => {
    if (!actionNotice) return;
    const timer = window.setTimeout(() => setActionNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [actionNotice]);

  const [costSummary, setCostSummary] = useState<IncidentCostResponse | null>(null);
  const [closing, setClosing] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [costError, setCostError] = useState<{ incidentId: string; message: string; } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [shieldRefreshKey, setShieldRefreshKey] = useState(0);
  const { shield, reload: reloadShield } = useIncidentShield(selectedIncidentId, shieldRefreshKey);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const detail = selectedIncidentId ? byId[selectedIncidentId] : undefined;
  const visibleCost =
    costSummary && costSummary.incidentId === selectedIncidentId ? costSummary : null;
  const visibleCostError =
    costError && costError.incidentId === selectedIncidentId ? costError.message : null;

  const { activeThinking } = getActiveThinking(liveEvents, nowMs);

  useIncidentStream(setCostSummary, setCostError, selectedIncidentId, loadDetail, setLiveFeed, applyEvent, setShieldRefreshKey);

  if (!selectedIncidentId) {
    return (
      <NoIncidentSelected
        setRoute={setRoute}
      />
    );
  }

  const { handleConfigureTarget, handleRetryPublish, handleRerun, handleClose } = createIncidentActions(
    setActionError,
    setBusyAction,
    selectedIncidentId,
    loadDetail,
    detail,
    setDismissedPublishReason,
    publishBlock,
    setActionNotice,
    closeReason,
    setClosing,
    setCloseReason,
  );

  const status = detail?.incident.status;
  const canRerun = status === 'received' || status === 'escalated';
  const isTerminal = status !== undefined && TERMINAL_STATUSES.has(status);

  const evidenceCount = detail
    ? detail.evidenceBlock.oracles.length + detail.evidenceBlock.exploitSummaries.length
    : 0;
  const traceCount = agentTraces.length + liveEvents.length;

  // Single priority-ordered notice slot so banners never stack on top of each other.
  const { renderPrimaryNotice } = createPrimaryNotice(
    status,
    error,
    actionError,
    showPublishBanner,
    publishBlock,
    isTerminal,
    busyAction,
    isOrgAdmin,
    handleConfigureTarget,
    handleRetryPublish,
    shield,
    activeTab,
    setActiveTab,
    actionNotice,
    visibleCostError,
  );

  return (
    <div className="space-y-4">
      {/* Header Island */}
      <IncidentCommandHeader
        setRoute={setRoute}
        detail={detail}
        status={status}
        openCampaign={openCampaign}
        loadDetail={loadDetail}
        selectedIncidentId={selectedIncidentId}
        loadingDetail={loadingDetail}
        canRerun={canRerun}
        handleRerun={handleRerun}
        busyAction={busyAction}
        isTerminal={isTerminal}
        setClosing={setClosing}
        visibleCost={visibleCost}
        activeThinking={activeThinking}
      />

      {/* Single priority notice */}
      {renderPrimaryNotice()}

      {/* Inline close confirmation */}
      {closing && !isTerminal && (
        <CloseIncidentForm
          handleClose={handleClose}
          closeReason={closeReason}
          setCloseReason={setCloseReason}
          setClosing={setClosing}
          busyAction={busyAction}
        />
      )}

      {/* Capsule segmented tabs to separate summary from deep evidence & live telemetry */}
      <IncidentCommandTabs
        shield={shield}
        evidenceCount={evidenceCount}
        traceCount={traceCount}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />

      {<IncidentCommandContent
        detail={detail}
        loadingDetail={loadingDetail}
        activeTab={activeTab}
        isTerminal={isTerminal}
        loadDetail={loadDetail}
        shield={shield}
        reloadShield={reloadShield}
        visibleCost={visibleCost}
        agentTraces={agentTraces}
        liveEvents={liveEvents}
      />}
    </div>
  );
}
