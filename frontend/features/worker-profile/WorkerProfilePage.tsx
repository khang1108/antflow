import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Cpu, Plus, Save } from 'lucide-react';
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
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';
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
        description="Create a digital worker to inspect its Job Description and governance."
      />
    );
  }
  // Keyed so switching workers starts from fresh per-worker state.
  return <WorkerProfileView key={worker.id} worker={worker} />;
}

function WorkerProfileView({ worker }: { worker: DigitalWorker }) {
  const orgId = useWorkforceStore((s) => s.organization.id);
  const jobDescriptions = useWorkforceStore((s) => s.jobDescriptions);
  const createSession = useWorkforceStore((s) => s.createSession);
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
    'w-full rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa] placeholder:text-[#5c708f] focus:border-[#7c66dc] focus:outline-none';

  return (
    <div>
      <PageHeader
        title="Worker profile"
        subtitle="Job architecture, authority, governance and performance."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRoute('workforce')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b3b55] bg-[#121e34] px-3 py-2 text-xs font-medium text-[#d4e0f2] transition-colors hover:border-[#41577a] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Workforce
            </button>
            <button
              type="button"
              onClick={() =>
                createSession({
                  orgId,
                  workerId: worker.id,
                  title: `New session with ${worker.name}`,
                  project: 'General Operations',
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3.5 py-2 text-xs font-semibold text-[#0a1020] hover:bg-[#fb923c]"
            >
              <Plus className="h-4 w-4" />
              Start session
            </button>
          </div>
        }
      />

      <div className="mb-7 flex items-center gap-4">
        <Avatar
          initials={worker.initials}
          src={worker.avatarUrl}
          color={worker.accentColor}
          size="lg"
        />
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-2xl font-semibold text-[#edf3ff]">{worker.name}</h2>
            <StatusPill status={worker.lifecycle} />
          </div>
          <p className="mt-1 text-xs text-[#8898b3]">
            {worker.role} · {worker.department} ·{' '}
            <span className="font-mono text-[11px]">{worker.id}</span>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.7fr_1fr]">
        <div className="space-y-4">
          <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
            <div className="text-[10px] font-bold tracking-[1.4px] text-[#8b99b3] uppercase">
              Digital job description · v{worker.activeJobDescriptionVersion}
            </div>
            <h3 className="mt-2 mb-3 text-[15px] font-semibold text-[#edf3ff]">
              Purpose & responsibilities
            </h3>
            <p className="text-xs leading-relaxed text-[#aabbd0]">
              {jd?.mission ?? worker.summary}
            </p>

            <h4 className="mt-4 mb-2 text-xs font-semibold text-[#e1eafd]">
              Key responsibilities
            </h4>
            <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[#aabbd0]">
              {(jd?.responsibilities ?? []).map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>

            <h4 className="mt-4 mb-2 text-xs font-semibold text-[#e1eafd]">
              Delegated authority
            </h4>
            <p className="text-xs leading-relaxed text-[#aabbd0]">
              {jd?.delegatedAuthoritySummary ?? 'Approvals required for all external actions.'}
            </p>

            <h4 className="mt-4 mb-2 text-xs font-semibold text-[#e1eafd]">Capabilities</h4>
            <div className="flex flex-wrap gap-1.5">
              {(jd?.capabilityRequirements ?? []).map((cap) => (
                <span
                  key={cap}
                  className="rounded-md border border-[#3a4566] bg-[#222942] px-2.5 py-1 text-[10px] text-[#c4cafa]"
                >
                  {cap}
                </span>
              ))}
            </div>
          </section>

          <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
            <h3 className="mb-4 text-[15px] font-semibold text-[#edf3ff]">
              Performance contract
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[10px] border border-[#26344c] bg-[#152239] p-3.5">
                <span className="block text-[10px] text-[#8898b3]">Success rate</span>
                <strong className="mt-1 block text-xl text-[#edf3ff]">
                  {worker.demoMetrics.successRate}%
                </strong>
              </div>
              <div className="rounded-[10px] border border-[#26344c] bg-[#152239] p-3.5">
                <span className="block text-[10px] text-[#8898b3]">Assignments</span>
                <strong className="mt-1 block text-xl text-[#edf3ff]">
                  {worker.demoMetrics.assignmentCount}
                </strong>
              </div>
            </div>

            <div className="mt-4 mb-1.5 flex justify-between text-[11px]">
              <span className="text-[#a6b6ca]">Success rate</span>
              <span>{worker.demoMetrics.successRate}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[#263149]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#6f65d7] to-[#ab9cff]"
                style={{
                  width: `${Math.max(0, Math.min(100, worker.demoMetrics.successRate))}%`,
                }}
              />
            </div>

            <h4 className="mt-4 mb-2 text-xs font-semibold text-[#e1eafd]">Role KPIs</h4>
            <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[#aabbd0]">
              {(jd?.kpiTargets ?? []).map((kpi) => (
                <li key={kpi}>{kpi}</li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] text-[#9bacbf]">
              Metrics update from verified operational events and traceable execution evidence.
            </p>
          </section>
        </div>

        <div className="space-y-4">
          <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
            <h3 className="mb-3 text-[15px] font-semibold text-[#edf3ff]">
              Enterprise identity
            </h3>
            {[
              ['Worker ID', worker.id],
              ['Organization', worker.orgId],
              ['Department', worker.department],
              ['Accountable human', worker.accountableHumanName],
              ['Runtime binding', worker.runtimeBindingRef],
              ['Lifecycle state', worker.lifecycle],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex justify-between gap-2 border-b border-[#1c2a42] py-3 text-[11px] last:border-b-0"
              >
                <span className="text-[#8192aa]">{label}</span>
                <b className="text-right font-semibold text-[#d9e4f4]">{value}</b>
              </div>
            ))}
          </section>

          <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#9f8cff]" />
                <h3 className="text-[15px] font-semibold text-[#edf3ff]">
                  AI Model
                </h3>
              </div>
              {backendDetail && (
                <button
                  type="button"
                  onClick={toggleEditing}
                  className="rounded-lg border border-[#2b3b55] bg-[#121e34] px-2.5 py-1 text-[11px] font-semibold text-[#d4e0f2] hover:border-[#41577a] hover:text-white"
                >
                  {editingLlm ? 'Cancel' : 'Change model'}
                </button>
              )}
            </div>

            <div className="space-y-2 text-[11px]">
              {[
                ['Provider', modelSummary.provider],
                ['Model', modelSummary.model],
                ['Reasoning effort', modelSummary.effort],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="flex justify-between gap-2 border-b border-[#1c2a42] py-2 last:border-b-0"
                >
                  <span className="text-[#8192aa]">{label}</span>
                  <b className="text-right font-mono text-[#d9e4f4]">{value}</b>
                </div>
              ))}
            </div>

            {backendMissing && (
              <p className="mt-2 text-[11px] text-[#8898b3]">
                Local preview worker — create it via the backend to pick a model.
              </p>
            )}

            {editingLlm && backendDetail && (
              <form
                onSubmit={handleSaveWorkerLlm}
                className="mt-4 space-y-3 border-t border-[#1c2a42] pt-4"
              >
                {llmError && (
                  <div className="rounded-lg border border-[#5f3947] bg-[#3a2430] px-3 py-2 text-xs text-[#ffc2c8]">
                    {llmError}
                  </div>
                )}

                <WorkerModelPicker
                  catalog={modelCatalog}
                  value={draftSelection}
                  onChange={setDraftSelection}
                  inputClassName={inputClass}
                  disabled={llmSaving}
                />

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={llmSaving}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#a28cff] bg-[#a28cff] px-3 py-1.5 text-xs font-semibold text-[#141329] hover:bg-[#b4a4ff] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {llmSaving ? 'Saving…' : 'Save model'}
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5 text-xs leading-relaxed text-[#aabbd0]">
            <h3 className="mb-3 text-[15px] font-semibold text-[#edf3ff]">Governance</h3>
            <p className="mb-2.5">
              <strong className="text-[#e3ebf8]">Human oversight:</strong> Required for external
              communications, financial execution, privileged changes and remote Git mutations.
            </p>
            <p className="mb-2.5">
              <strong className="text-[#e3ebf8]">Identity separation:</strong> Organizational
              identity remains independent from provider-specific runtime session IDs.
            </p>
            <p>
              <strong className="text-[#e3ebf8]">Audit:</strong> Every action carries worker ID,
              assignment ID, actor, policy decision and evidence reference.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
