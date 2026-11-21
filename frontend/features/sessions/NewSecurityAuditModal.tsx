import { useEffect, useState, type FormEvent } from 'react';
import {
  GitBranch,
  Layers,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Workflow,
} from 'lucide-react';
import { Modal } from '@/shared/ui/Modal';
import {
  securityApi,
  type AuditScope,
  type RegisteredTargetDto,
  type SkillPackDto,
  type TargetLanguage,
} from '@/shared/api/securityApi';
import { useWorkforceStore } from '../../store/useWorkforceStore';

const FALLBACK_SKILL_PACKS: SkillPackDto[] = [
  {
    id: 'owasp-deep',
    label: 'OWASP Deep',
    description: 'Multi-step Auth/JWT, Multi-Tenant BOLA, Chained SSRF, Zip-Slip, Race Conditions',
  },
  {
    id: 'fintech-superapp-tt77',
    label: 'Fintech & TT-77/2025/TT-NHNN',
    description: '3-month periodic compliance, High/Critical controls, Double-Entry Ledger, CMRF',
  },
  {
    id: 'anti-scam-patterns',
    label: 'Anti-Scam Patterns',
    description: '302 Open Redirect OTP traps, JSBridge Origin-Desync, AI Copilot Prompt Injection',
  },
];

const FALLBACK_TARGETS: RegisteredTargetDto[] = [
  {
    targetId: 'finledger-pay',
    displayName: 'FinLedger Pay',
    language: 'node_ts',
    repoRef: 'backend/fixtures/targets/finledger-pay',
    baseBranch: 'main',
    defaultSkillPacks: ['owasp-deep', 'fintech-superapp-tt77', 'anti-scam-patterns'],
    bugCount: 3,
    decoyCount: 2,
  },
  {
    targetId: 'superapp-mini-gateway',
    displayName: 'SuperApp Mini-Gateway',
    language: 'node_ts',
    repoRef: 'backend/fixtures/targets/superapp-mini-gateway',
    baseBranch: 'main',
    defaultSkillPacks: ['owasp-deep', 'fintech-superapp-tt77', 'anti-scam-patterns'],
    bugCount: 2,
    decoyCount: 1,
  },
  {
    targetId: 'docflow-vault-py',
    displayName: 'DocFlow Vault (Python)',
    language: 'python',
    repoRef: 'backend/fixtures/targets/docflow-vault-py',
    baseBranch: 'main',
    defaultSkillPacks: ['owasp-deep'],
    bugCount: 2,
    decoyCount: 1,
  },
];

interface NewSecurityAuditModalProps {
  open: boolean;
  onClose: () => void;
  onAuditCreated?: (sessionId: string) => void;
}

type ModalTab = 'audit' | 'register';

export function NewSecurityAuditModal({
  open,
  onClose,
  onAuditCreated,
}: NewSecurityAuditModalProps) {
  const {
    security,
    setSecurityTargets,
    ingestSecurityEvent,
    resetSecuritySessionState,
    setRoute,
    showToast,
  } = useWorkforceStore();

  const [tab, setTab] = useState<ModalTab>('audit');
  const [usingPreviewCatalog, setUsingPreviewCatalog] = useState(false);

  // Audit form state
  const [selectedTargetId, setSelectedTargetId] = useState('finledger-pay');
  const [auditScope, setAuditScope] = useState<AuditScope>('full_service');
  const [baseRef, setBaseRef] = useState('main');
  const [selectedSkillPacks, setSelectedSkillPacks] = useState<string[]>([
    'owasp-deep',
    'fintech-superapp-tt77',
  ]);
  const [useCanvasDag, setUseCanvasDag] = useState(false);
  const [submittingAudit, setSubmittingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Register Target form state
  const [regTargetId, setRegTargetId] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regRepoRef, setRegRepoRef] = useState('');
  const [regGithubRepo, setRegGithubRepo] = useState('');
  const [regBaseBranch, setRegBaseBranch] = useState('main');
  const [regLanguage, setRegLanguage] = useState<TargetLanguage>('node_ts');
  const [regStartCommand, setRegStartCommand] = useState('npm start');
  const [regHealthUrl, setRegHealthUrl] = useState('http://127.0.0.1:4000/health');
  const [regTestCommand, setRegTestCommand] = useState('npm test');
  const [regEnvFile, setRegEnvFile] = useState('.env.sandbox');
  const [regSkillPacks, setRegSkillPacks] = useState<string[]>(['owasp-deep']);
  const [submittingTarget, setSubmittingTarget] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  const targets =
    security.targets.length > 0 ? security.targets : FALLBACK_TARGETS;
  const skillPacks =
    security.skillPacks.length > 0 ? security.skillPacks : FALLBACK_SKILL_PACKS;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    securityApi
      .listTargets()
      .then((res) => {
        if (cancelled) return;
        setUsingPreviewCatalog(false);
        setSecurityTargets(res.targets, res.skillPacks);
        if (res.targets.length > 0) {
          setSelectedTargetId((prev) => {
            const existing = res.targets.find((t) => t.targetId === prev);
            if (existing) {
              return prev;
            }
            const first = res.targets[0]!;
            setSelectedSkillPacks(first.defaultSkillPacks);
            return first.targetId;
          });
        }
      })
      .catch(() => {
        if (cancelled) return;
        setUsingPreviewCatalog(true);
        if (security.targets.length === 0) {
          setSecurityTargets(FALLBACK_TARGETS, FALLBACK_SKILL_PACKS);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, setSecurityTargets, security.targets.length]);

  const activeTarget = targets.find((t) => t.targetId === selectedTargetId);

  function handleSelectTarget(target: RegisteredTargetDto) {
    setSelectedTargetId(target.targetId);
    setSelectedSkillPacks(target.defaultSkillPacks);
    setBaseRef(target.baseBranch || 'main');
  }

  function toggleSkillPack(
    id: string,
    current: string[],
    setter: (next: string[]) => void,
  ) {
    if (current.includes(id)) {
      if (current.length === 1) return;
      setter(current.filter((item) => item !== id));
    } else {
      setter([...current, id]);
    }
  }

  async function handleStartAudit(e: FormEvent) {
    e.preventDefault();
    setAuditError(null);
    setSubmittingAudit(true);

    try {
      const response = await securityApi.createAudit({
        targetId: selectedTargetId,
        auditScope,
        baseRef: auditScope === 'diff_scoped' ? baseRef.trim() || 'main' : undefined,
        skillPacks: selectedSkillPacks,
        useCanvasDag,
      });

      resetSecuritySessionState();
      ingestSecurityEvent({
        id: `local-init-${response.sessionId}`,
        sessionId: response.sessionId,
        sequenceNumber: 0,
        eventType:
          response.status === 'queued' ? 'AUDIT_QUEUED' : 'AUDIT_STARTED',
        payload: {
          queuePosition: response.queuePosition,
          targetId: selectedTargetId,
        },
        occurredAt: new Date().toISOString(),
      });

      showToast(
        response.status === 'queued'
          ? `Audit queued (Sandbox slot #${response.queuePosition ?? 1})`
          : `Security audit started for ${activeTarget?.displayName ?? selectedTargetId}`,
      );
      onAuditCreated?.(response.sessionId);
      setRoute('sessions');
      onClose();
    } catch (err) {
      setAuditError(
        err instanceof Error
          ? err.message
          : 'Failed to start security audit. Ensure backend /api/v1/security/audits is running.',
      );
    } finally {
      setSubmittingAudit(false);
    }
  }

  async function handleRegisterTarget(e: FormEvent) {
    e.preventDefault();
    setRegisterError(null);

    if (!/^[a-z0-9-]+$/.test(regTargetId.trim())) {
      setRegisterError(
        'targetId must use lowercase letters, digits, and hyphens only (e.g. payment-core-svc).',
      );
      return;
    }

    setSubmittingTarget(true);
    try {
      const res = await securityApi.registerTarget({
        targetId: regTargetId.trim(),
        displayName: regDisplayName.trim(),
        repoRef: regRepoRef.trim(),
        githubSandboxRepo: regGithubRepo.trim() || undefined,
        baseBranch: regBaseBranch.trim() || 'main',
        runtime: {
          language: regLanguage,
          startCommand: regStartCommand.trim(),
          healthUrl: regHealthUrl.trim() || undefined,
          testCommand: regTestCommand.trim(),
          envFile: regEnvFile.trim() || '.env.sandbox',
        },
        defaultSkillPacks: regSkillPacks,
      });

      const nextTargets = [
        ...targets.filter((t) => t.targetId !== res.target.targetId),
        res.target,
      ];
      setSecurityTargets(nextTargets, skillPacks);
      handleSelectTarget(res.target);
      showToast(`Registered target "${res.target.displayName}"`);
      setTab('audit');
    } catch (err) {
      setRegisterError(
        err instanceof Error
          ? err.message
          : 'Failed to register target manifest.',
      );
    } finally {
      setSubmittingTarget(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New Security Audit"
      maxWidthClassName="max-w-[680px]"
    >
      {/* Tabs */}
      <div className="mb-5 flex gap-2 border-b border-[#2a3954] pb-3">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
            tab === 'audit'
              ? 'bg-[#2a3f66] text-white'
              : 'text-[#8c9eb6] hover:bg-[#1b2942] hover:text-white'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Registered Targets
        </button>
        <button
          type="button"
          onClick={() => setTab('register')}
          className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
            tab === 'register'
              ? 'bg-[#2a3f66] text-white'
              : 'text-[#8c9eb6] hover:bg-[#1b2942] hover:text-white'
          }`}
        >
          <PlusCircle className="h-4 w-4" />
          Register New Product Target
        </button>
      </div>

      {usingPreviewCatalog && (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          Backend target registry is not connected yet — displaying canonical
          AntFlow targets in preview mode.
        </div>
      )}

      {tab === 'audit' ? (
        <form onSubmit={handleStartAudit} className="space-y-4">
          {/* Target Selector */}
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[#8c9eb6]">
              Product Target (antflow.target.json)
            </label>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {targets.map((target) => {
                const selected = target.targetId === selectedTargetId;
                return (
                  <button
                    key={target.targetId}
                    type="button"
                    onClick={() => handleSelectTarget(target)}
                    className={`rounded-xl border p-3 text-left transition ${
                      selected
                        ? 'border-[#5a8dee] bg-[#1b2e4f] text-white'
                        : 'border-[#2c3b57] bg-[#0d1728] text-[#c5d3e8] hover:border-[#43516b]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-sm font-semibold">
                        {target.displayName}
                      </span>
                      <span className="rounded bg-[#22324d] px-1.5 py-0.5 text-[10px] font-mono uppercase text-[#9db4d4]">
                        {target.language}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-[11px] text-[#7c90ad]">
                      {target.repoRef}
                    </p>
                    {(target.bugCount !== undefined ||
                      target.decoyCount !== undefined) && (
                      <p className="mt-1.5 text-[11px] text-[#9db4d4]">
                        {target.bugCount ?? 0} vulns · {target.decoyCount ?? 0}{' '}
                        decoys
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
            {activeTarget?.language === 'other' && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                Dynamic Docker verification supports Node.js/TS and Python only.
                This target will run Security Graphify + Recon and report{' '}
                <code>UNSUPPORTED_RUNTIME</code>.
              </p>
            )}
          </div>

          {/* Audit Scope */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#8c9eb6]">
                Audit Scope
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAuditScope('full_service')}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    auditScope === 'full_service'
                      ? 'border-[#5a8dee] bg-[#1b2e4f] text-white'
                      : 'border-[#2c3b57] bg-[#0d1728] text-[#8c9eb6]'
                  }`}
                >
                  Full Service (TT-77)
                </button>
                <button
                  type="button"
                  onClick={() => setAuditScope('diff_scoped')}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    auditScope === 'diff_scoped'
                      ? 'border-[#5a8dee] bg-[#1b2e4f] text-white'
                      : 'border-[#2c3b57] bg-[#0d1728] text-[#8c9eb6]'
                  }`}
                >
                  PR / Diff Blast Radius
                </button>
              </div>
            </div>

            {auditScope === 'diff_scoped' && (
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-[#8c9eb6]">
                  <GitBranch className="h-3.5 w-3.5" /> Base Ref
                </label>
                <input
                  type="text"
                  value={baseRef}
                  onChange={(e) => setBaseRef(e.target.value)}
                  placeholder="main"
                  className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
                />
              </div>
            )}
          </div>

          {/* Skill Packs */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#8c9eb6]">
              <Layers className="h-3.5 w-3.5" /> Domain Skill Packs
            </label>
            <div className="space-y-2">
              {skillPacks.map((pack) => {
                const checked = selectedSkillPacks.includes(pack.id);
                return (
                  <label
                    key={pack.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs transition ${
                      checked
                        ? 'border-[#5a8dee]/70 bg-[#172844] text-white'
                        : 'border-[#273650] bg-[#0d1728] text-[#8c9eb6]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        toggleSkillPack(
                          pack.id,
                          selectedSkillPacks,
                          setSelectedSkillPacks,
                        )
                      }
                      className="mt-0.5 accent-[#5a8dee]"
                    />
                    <span>
                      <strong className="block text-sm text-[#edf3ff]">
                        {pack.label}
                      </strong>
                      <span className="text-[#8c9eb6]">{pack.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Workflow Mode */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#8c9eb6]">
              <Workflow className="h-3.5 w-3.5" /> Workforce DAG Blueprint
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setUseCanvasDag(false)}
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  !useCanvasDag
                    ? 'border-[#5a8dee] bg-[#1b2e4f] text-white'
                    : 'border-[#2c3b57] bg-[#0d1728] text-[#8c9eb6]'
                }`}
              >
                AntFlow Core Blueprint (4 Workers)
              </button>
              <button
                type="button"
                onClick={() => setUseCanvasDag(true)}
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  useCanvasDag
                    ? 'border-[#5a8dee] bg-[#1b2e4f] text-white'
                    : 'border-[#2c3b57] bg-[#0d1728] text-[#8c9eb6]'
                }`}
              >
                Active Custom DAG (Canvas)
              </button>
            </div>
          </div>

          {auditError && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {auditError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#324361] px-4 py-2 text-sm text-[#c5d3e8] hover:bg-[#1b2942]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingAudit || !selectedTargetId}
              className="rounded-lg bg-[#4d84ff] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3c73f0] disabled:opacity-50"
            >
              {submittingAudit ? 'Starting Audit...' : 'Launch Security Audit'}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleRegisterTarget} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Target ID (slug) *
              </label>
              <input
                required
                value={regTargetId}
                onChange={(e) => setRegTargetId(e.target.value)}
                placeholder="wallet-ledger-svc"
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Display Name *
              </label>
              <input
                required
                value={regDisplayName}
                onChange={(e) => setRegDisplayName(e.target.value)}
                placeholder="Wallet Ledger Service"
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Repo Ref (Local path or internal Git HTTPS) *
              </label>
              <input
                required
                value={regRepoRef}
                onChange={(e) => setRegRepoRef(e.target.value)}
                placeholder="https://github.com/org/wallet-ledger-svc"
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                GitHub Sandbox Repo (optional, for Draft PR)
              </label>
              <input
                value={regGithubRepo}
                onChange={(e) => setRegGithubRepo(e.target.value)}
                placeholder="owner/antflow-sandbox"
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Runtime Language *
              </label>
              <select
                value={regLanguage}
                onChange={(e) => setRegLanguage(e.target.value as TargetLanguage)}
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              >
                <option value="node_ts">Node.js / TypeScript</option>
                <option value="python">Python</option>
                <option value="other">Other (Recon Only)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Base Branch *
              </label>
              <input
                required
                value={regBaseBranch}
                onChange={(e) => setRegBaseBranch(e.target.value)}
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Sandbox Env File
              </label>
              <input
                value={regEnvFile}
                onChange={(e) => setRegEnvFile(e.target.value)}
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Start Command *
              </label>
              <input
                required
                value={regStartCommand}
                onChange={(e) => setRegStartCommand(e.target.value)}
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Health URL
              </label>
              <input
                value={regHealthUrl}
                onChange={(e) => setRegHealthUrl(e.target.value)}
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#8c9eb6]">
                Test Command *
              </label>
              <input
                required
                value={regTestCommand}
                onChange={(e) => setRegTestCommand(e.target.value)}
                className="w-full rounded-lg border border-[#324361] bg-[#0b1322] px-3 py-2 text-sm text-white outline-none focus:border-[#5a8dee]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#8c9eb6]">
              Default Skill Packs
            </label>
            <div className="flex flex-wrap gap-2">
              {skillPacks.map((pack) => {
                const active = regSkillPacks.includes(pack.id);
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() =>
                      toggleSkillPack(pack.id, regSkillPacks, setRegSkillPacks)
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${
                      active
                        ? 'border-[#5a8dee] bg-[#1b2e4f] text-white'
                        : 'border-[#2c3b57] bg-[#0d1728] text-[#8c9eb6]'
                    }`}
                  >
                    {pack.label}
                  </button>
                );
              })}
            </div>
          </div>

          {registerError && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {registerError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#324361] px-4 py-2 text-sm text-[#c5d3e8] hover:bg-[#1b2942]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingTarget}
              className="rounded-lg bg-[#4d84ff] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3c73f0] disabled:opacity-50"
            >
              {submittingTarget ? 'Registering...' : 'Register Target'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
