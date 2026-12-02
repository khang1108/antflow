import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Save, ShieldCheck } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import type { DigitalWorker } from '@domain/index';
import { ApiError } from '@/shared/api/httpClient';
import {
  integrationsApi,
  type AvailableLlmModelProviderDto,
} from '@/shared/api/integrationsApi';
import {
  parseRuntimeBindingModel,
  workersApi,
  type BackendWorkerDetailResponse,
  type WorkerModelSelectionDto,
} from '@/shared/api/workersApi';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { InsightCard } from '@/shared/ui/IslandCard';
import { PageHeader } from '@/shared/ui/PageHeader';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';
import { WorkerAgentCostsPanel } from './WorkerAgentCostsPanel';
import { WorkerGovernancePanel } from './WorkerGovernancePanel';
import { WorkerAgentCatalog } from '@/features/campaigns/components/RedTeamCampaignDetail';
import '@/features/campaigns/styles/red-team-workspace.css';
import { WorkerModelPicker } from '@/features/workforce/WorkerModelPicker';
import { describeModelSelection } from '@/features/workforce/workerModelSelection';

function formatSandboxDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function formatTelemetryTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleString();
}

export function WorkerProfilePage() {
  const workers = useWorkforceStore((s) => s.workers);
  const selectedWorkerId = useWorkforceStore((s) => s.selectedWorkerId);
  const worker = workers.find((w) => w.id === selectedWorkerId) ?? workers[0];

  if (!worker) {
    return (
      <EmptyState
        title="No workers"
        description="No response team members are available to inspect yet."
      />
    );
  }
  return <WorkerProfileView key={worker.id} worker={worker} />;
}

function WorkerProfileView({ worker }: { worker: DigitalWorker }) {
  const updateWorkerRuntimeBinding = useWorkforceStore((s) => s.updateWorkerRuntimeBinding);
  const showToast = useWorkforceStore((s) => s.showToast);
  const setRoute = useWorkforceStore((s) => s.setRoute);

  const [backendDetail, setBackendDetail] = useState<BackendWorkerDetailResponse | null>(null);
  const [backendMissing, setBackendMissing] = useState(false);
  const [modelCatalog, setModelCatalog] = useState<AvailableLlmModelProviderDto[]>([]);
  const [editingLlm, setEditingLlm] = useState(false);
  const [draftSelection, setDraftSelection] = useState<WorkerModelSelectionDto | null>(null);
  const [llmSaving, setLlmSaving] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void workersApi
      .getWorkerDetail(worker.id)
      .then((detail) => {
        if (active) setBackendDetail(detail);
      })
      .catch((err) => {
        if (active && err instanceof ApiError && err.statusCode === 404) {
          setBackendMissing(true);
        }
      });
    void integrationsApi
      .listAvailableModels()
      .then((res) => {
        if (active) setModelCatalog(res.providers);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [worker.id]);

  const syncBackendWorkers = useWorkforceStore((s) => s.syncBackendWorkers);

  const handleGovernanceChanged = async (message: string) => {
    const refreshed = await workersApi.getWorkerDetail(worker.id);
    setBackendDetail(refreshed);
    await syncBackendWorkers();
    showToast(message);
  };

  const activeJd = backendDetail?.activeJd ?? null;

  const jdVersionNumber = activeJd?.versionNumber ?? worker.activeJobDescriptionVersion;
  const jdMission = activeJd?.mission ?? worker.summary;
  const jdResponsibilities = activeJd?.responsibilities ?? [];
  const jdDelegatedAuthority =
    activeJd?.escalationPolicy ?? 'Approvals required for all external actions.';
  const jdCapabilities = activeJd?.capabilities ?? [];
  const jdKpis = activeJd?.kpis ?? [];
  const jdPolicyRefs = activeJd?.policyRefs ?? [];

  const accountableHumanName =
    backendDetail?.accountableHuman?.displayName ?? worker.accountableHumanName;
  const metrics = backendDetail?.metrics ?? null;
  const totalTokens = metrics ? metrics.inputTokens + metrics.outputTokens : 0;

  const liveBindingRef = backendDetail?.worker.runtimeBindingRef ?? worker.runtimeBindingRef;
  const currentSelection = parseRuntimeBindingModel(liveBindingRef);
  const modelSummary = describeModelSelection(currentSelection, modelCatalog);

  const toggleEditing = () => {
    setEditingLlm((prev) => !prev);
    setDraftSelection(currentSelection);
    setLlmError(null);
  };

  const handleSaveWorkerLlm = async (event: FormEvent) => {
    event.preventDefault();
    if (!backendDetail) return;
    setLlmError(null);
    setLlmSaving(true);
    try {
      await workersApi.updateWorkerProfile(backendDetail.worker.id, {
        expectedVersion: backendDetail.worker.version,
        modelSelection: draftSelection,
      });
      const refreshed = await workersApi.getWorkerDetail(backendDetail.worker.id);
      setBackendDetail(refreshed);
      updateWorkerRuntimeBinding(worker.id, refreshed.worker.runtimeBindingRef);
      setEditingLlm(false);
      showToast('Updated worker AI model.');
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to update AI model.');
    } finally {
      setLlmSaving(false);
    }
  };

  const inputClass = 'af-capsule-select w-full';

  return (
    <div className="space-y-5">
      <PageHeader
        title={worker.name}
        subtitle={`${worker.role} · ${worker.department} · ${worker.id}`}
        actions={
          <Button variant="secondary" onClick={() => setRoute('response-team')}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Response Team
          </Button>
        }
      />

      <div className="af-island flex flex-wrap items-center gap-4 p-5">
        <Avatar
          initials={worker.initials}
          src={worker.avatarUrl}
          color={worker.accentColor}
          size="lg"
        />
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-semibold text-zinc-100">{worker.role}</span>
            <StatusPill status={backendDetail?.worker.lifecycleState ?? worker.lifecycle} />
          </div>
          <p className="text-xs text-zinc-400">
            Accountable human: <span className="text-zinc-200">{accountableHumanName}</span> · JD v
            {jdVersionNumber}
          </p>
        </div>
      </div>

      <WorkerAgentCatalog role={worker.role} />
      <InlineAlert tone="info">Worker usage metrics use the legacy attribution model. They are not authoritative per-agent campaign costs.</InlineAlert>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.55fr_1fr]">
        <div className="space-y-5">
          <section className="af-island space-y-4 p-5">
            <div className="border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
              <h2 className="text-xs font-semibold text-zinc-100">
                Job Description · v{jdVersionNumber}
              </h2>
            </div>

            <p className="text-xs leading-relaxed text-zinc-300">{jdMission}</p>

            {jdResponsibilities.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">
                  Key responsibilities
                </h3>
                <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-zinc-300">
                  {jdResponsibilities.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            <InsightCard
              tone="neutral"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              title="Delegated Authority"
            >
              {jdDelegatedAuthority}
            </InsightCard>

            {jdCapabilities.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">Capabilities</h3>
                <div className="flex flex-wrap gap-1.5">
                  {jdCapabilities.map((cap) => (
                    <span
                      key={cap}
                      className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {jdPolicyRefs.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">
                  Policy references
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {jdPolicyRefs.map((ref) => (
                    <span
                      key={ref}
                      className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400"
                    >
                      {ref}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="af-island space-y-4 p-5">
            <div className="flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
              <h2 className="text-xs font-semibold text-zinc-100">Performance Contract</h2>
              <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-xs font-medium text-zinc-200 tabular-nums">
                {metrics
                  ? metrics.runsCount > 0
                    ? `${metrics.runsCount} ${metrics.runsCount === 1 ? 'run' : 'runs'}`
                    : 'No runs yet'
                  : backendMissing
                    ? 'No backend telemetry'
                    : 'Loading telemetry…'}
              </span>
            </div>

            {metrics ? (
              <div className="space-y-3">
                <div className="af-subcard overflow-hidden">
                  <div className="grid grid-cols-2 divide-y divide-dashed divide-[var(--border-subtle-strong)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                    <div className="p-3.5">
                      <div className="text-[0.6875rem] text-zinc-400">Execution runs</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                        {metrics.runsCount > 0 ? metrics.runsCount.toLocaleString() : 'No runs yet'}
                      </div>
                    </div>
                    <div className="p-3.5">
                      <div className="text-[0.6875rem] text-zinc-400">Total tokens</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                        {totalTokens.toLocaleString()}
                      </div>
                      <div className="mt-0.5 font-mono text-[0.6875rem] text-zinc-400 tabular-nums">
                        {metrics.inputTokens.toLocaleString()} in ·{' '}
                        {metrics.outputTokens.toLocaleString()} out
                      </div>
                    </div>
                    <div className="p-3.5">
                      <div className="text-[0.6875rem] text-zinc-400">Estimated USD</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                        ${metrics.estimatedUsd.toFixed(4)}
                      </div>
                    </div>
                    <div className="p-3.5">
                      <div className="text-[0.6875rem] text-zinc-400">Sandbox runs</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                        {metrics.sandboxRuns.toLocaleString()}
                      </div>
                      <div className="mt-0.5 font-mono text-[0.6875rem] text-zinc-400 tabular-nums">
                        {formatSandboxDuration(metrics.sandboxMs)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="af-subcard p-3.5">
                    <SegmentedMeter
                      value={Math.min(100, metrics.runsCount * 15)}
                      segments={18}
                      tone={metrics.runsCount > 0 ? 'emerald' : 'zinc'}
                      compact
                      label="Execution Activity"
                      valueLabel={`${metrics.runsCount} runs`}
                    />
                  </div>
                  <div className="af-subcard p-3.5">
                    <SegmentedMeter
                      value={metrics.iamDeniedCount > 0 ? Math.min(100, metrics.iamDeniedCount * 20) : 0}
                      segments={18}
                      tone={metrics.iamDeniedCount > 0 ? 'rose' : 'emerald'}
                      compact
                      label="IAM Denials Enforced"
                      valueLabel={metrics.iamDeniedCount}
                    />
                  </div>
                </div>

                {metrics.lastActiveAt && (
                  <div className="text-right text-xs text-zinc-400">
                    Last active:{' '}
                    <span className="font-mono text-zinc-200 tabular-nums">
                      {formatTelemetryTimestamp(metrics.lastActiveAt)}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="af-subcard px-3.5 py-3 text-xs text-zinc-400">
                {backendMissing
                  ? 'Local preview worker — operational telemetry is only recorded for backend-managed workers.'
                  : 'Loading verified execution telemetry from backend…'}
              </p>
            )}

            {jdKpis.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">Role KPIs</h3>
                <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-zinc-300">
                  {jdKpis.map((kpi) => (
                    <li key={kpi}>{kpi}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-[0.75rem] text-zinc-400">
              Metrics update from verified operational events and traceable execution evidence.
            </p>
          </section>
        </div>

        <div className="space-y-5">
          <section className="af-island p-5">
            <h2 className="border-b border-dashed border-[var(--border-subtle-strong)] pb-3 text-xs font-semibold text-zinc-100">
              Enterprise Identity
            </h2>
            <dl className="divide-y divide-dashed divide-[var(--border-subtle-strong)] text-xs">
              {[
                ['Worker ID', worker.id],
                ['Organization', worker.orgId],
                ['Department', worker.department],
                ['Accountable human', accountableHumanName],
                ['Runtime binding', liveBindingRef],
                ['Lifecycle state', backendDetail?.worker.lifecycleState ?? worker.lifecycle],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-2.5">
                  <dt className="text-zinc-400">{label}</dt>
                  <dd className="truncate text-right font-mono text-[0.75rem] text-zinc-200">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="af-island p-5">
            <div className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
              <h2 className="text-xs font-semibold text-zinc-100">AI Model</h2>
              {backendDetail && (
                <Button variant="secondary" size="xs" onClick={toggleEditing}>
                  {editingLlm ? 'Cancel' : 'Change model'}
                </Button>
              )}
            </div>

            <dl className="divide-y divide-dashed divide-[var(--border-subtle-strong)] text-xs">
              {[
                ['Provider', modelSummary.provider],
                ['Model', modelSummary.model],
                ['Reasoning effort', modelSummary.effort],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-2.5">
                  <dt className="text-zinc-400">{label}</dt>
                  <dd className="truncate text-right font-mono text-[0.75rem] text-zinc-200">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            {backendMissing && (
              <p className="mt-2 text-[0.75rem] text-zinc-400">
                Local preview worker — not backed by the server, so the model cannot be changed.
              </p>
            )}

            {editingLlm && backendDetail && (
              <form
                onSubmit={handleSaveWorkerLlm}
                className="disclosure-enter mt-3 space-y-3 border-t border-dashed border-[var(--border-subtle-strong)] pt-3"
              >
                {llmError && <InlineAlert tone="danger">{llmError}</InlineAlert>}

                <WorkerModelPicker
                  catalog={modelCatalog}
                  value={draftSelection}
                  onChange={setDraftSelection}
                  inputClassName={inputClass}
                  disabled={llmSaving}
                />

                <div className="flex justify-end">
                  <Button type="submit" variant="primary" size="sm" disabled={llmSaving}>
                    <Save className="h-3.5 w-3.5" />
                    {llmSaving ? 'Saving…' : 'Save model'}
                  </Button>
                </div>
              </form>
            )}
          </section>

          {backendDetail && (
            <WorkerGovernancePanel detail={backendDetail} onChanged={handleGovernanceChanged} />
          )}
          <WorkerAgentCostsPanel workerId={worker.id} role={worker.role} />
        </div>
      </div>
    </div>
  );
}
