import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Save } from 'lucide-react';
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
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';
import { WorkerGovernancePanel } from './WorkerGovernancePanel';
import { WorkerModelPicker } from '@/features/workforce/WorkerModelPicker';
import { describeModelSelection } from '@/features/workforce/workerModelSelection';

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
  const jobDescriptions = useWorkforceStore((s) => s.jobDescriptions);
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

  const jd = jobDescriptions.find(
    (j) => j.workerId === worker.id && j.version === worker.activeJobDescriptionVersion,
  );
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

  const inputClass =
    'h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600';

  return (
    <div className="space-y-6">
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

      <div className="flex items-center gap-4">
        <Avatar
          initials={worker.initials}
          src={worker.avatarUrl}
          color={worker.accentColor}
          size="lg"
        />
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-medium text-zinc-200">{worker.role}</span>
            <StatusPill status={worker.lifecycle} />
          </div>
          <p className="text-xs text-zinc-400">
            Accountable human: <span className="text-zinc-200">{worker.accountableHumanName}</span> ·
            JD v{worker.activeJobDescriptionVersion}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.55fr_1fr]">
        <div className="space-y-5">
          <section className="space-y-4 rounded-lg border border-zinc-800 bg-[#111114] p-4">
            <div className="border-b border-zinc-800/80 pb-3">
              <h2 className="text-xs font-semibold text-zinc-100">
                Job Description · v{worker.activeJobDescriptionVersion}
              </h2>
            </div>

            <p className="text-xs leading-relaxed text-zinc-300">
              {jd?.mission ?? worker.summary}
            </p>

            {(jd?.responsibilities ?? []).length > 0 && (
              <div>
                <h3 className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">
                  Key responsibilities
                </h3>
                <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-zinc-300">
                  {(jd?.responsibilities ?? []).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <h3 className="mb-1 text-[0.75rem] font-medium text-zinc-400">Delegated authority</h3>
              <p className="text-xs leading-relaxed text-zinc-300">
                {jd?.delegatedAuthoritySummary ?? 'Approvals required for all external actions.'}
              </p>
            </div>

            {(jd?.capabilityRequirements ?? []).length > 0 && (
              <div>
                <h3 className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">Capabilities</h3>
                <div className="flex flex-wrap gap-1.5">
                  {(jd?.capabilityRequirements ?? []).map((cap) => (
                    <span
                      key={cap}
                      className="rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-lg border border-zinc-800 bg-[#111114] p-4">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <h2 className="text-xs font-semibold text-zinc-100">Performance Contract</h2>
              <span className="font-mono text-xs font-medium text-zinc-100 tabular-nums">
                {worker.demoMetrics.successRate}% success
              </span>
            </div>

            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-zinc-200"
                style={{
                  width: `${Math.max(0, Math.min(100, worker.demoMetrics.successRate))}%`,
                }}
              />
            </div>

            {(jd?.kpiTargets ?? []).length > 0 && (
              <div>
                <h3 className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">Role KPIs</h3>
                <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-zinc-300">
                  {(jd?.kpiTargets ?? []).map((kpi) => (
                    <li key={kpi}>{kpi}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-[0.75rem] text-zinc-500">
              Metrics update from verified operational events and traceable execution evidence.
            </p>
          </section>
        </div>

        <div className="space-y-5">
          <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
            <h2 className="border-b border-zinc-800/80 pb-3 text-xs font-semibold text-zinc-100">
              Enterprise Identity
            </h2>
            <dl className="divide-y divide-zinc-800/60 text-xs">
              {[
                ['Worker ID', worker.id],
                ['Organization', worker.orgId],
                ['Department', worker.department],
                ['Accountable human', worker.accountableHumanName],
                ['Runtime binding', worker.runtimeBindingRef],
                ['Lifecycle state', worker.lifecycle],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-2.5">
                  <dt className="text-zinc-500">{label}</dt>
                  <dd className="truncate text-right font-mono text-[0.75rem] text-zinc-200">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
              <h2 className="text-xs font-semibold text-zinc-100">AI Model</h2>
              {backendDetail && (
                <Button variant="secondary" size="xs" onClick={toggleEditing}>
                  {editingLlm ? 'Cancel' : 'Change model'}
                </Button>
              )}
            </div>

            <dl className="divide-y divide-zinc-800/60 text-xs">
              {[
                ['Provider', modelSummary.provider],
                ['Model', modelSummary.model],
                ['Reasoning effort', modelSummary.effort],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-2.5">
                  <dt className="text-zinc-500">{label}</dt>
                  <dd className="truncate text-right font-mono text-[0.75rem] text-zinc-200">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            {backendMissing && (
              <p className="mt-2 text-[0.75rem] text-zinc-500">
                Local preview worker — not backed by the server, so the model cannot be changed.
              </p>
            )}

            {editingLlm && backendDetail && (
              <form
                onSubmit={handleSaveWorkerLlm}
                className="disclosure-enter mt-3 space-y-3 border-t border-zinc-800/80 pt-3"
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
        </div>
      </div>
    </div>
  );
}
