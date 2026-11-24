import { useEffect, useState, type FormEvent } from 'react';
import { GitBranch, Layers, PlusCircle, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  securityApi,
  type AuditScope,
  type RegisteredTargetDto,
  type TargetLanguage,
} from '@/shared/api/securityApi';
import { useWorkforceStore } from '../../store/useWorkforceStore';

interface NewSecurityAuditModalProps {
  open: boolean;
  onClose: () => void;
  onAuditCreated?: (sessionId: string) => void;
}

type ModalTab = 'audit' | 'register';

const INPUT_CLASS =
  'h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600';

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
    showToast,
  } = useWorkforceStore();

  const [tab, setTab] = useState<ModalTab>('audit');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [auditScope, setAuditScope] = useState<AuditScope>('full_service');
  const [baseRef, setBaseRef] = useState('main');
  const [selectedSkillPacks, setSelectedSkillPacks] = useState<string[]>([]);
  const [submittingAudit, setSubmittingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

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
  const [regSkillPacks, setRegSkillPacks] = useState<string[]>([]);
  const [submittingTarget, setSubmittingTarget] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  const targets = security.targets;
  const skillPacks = security.skillPacks;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    securityApi
      .listTargets()
      .then((res) => {
        if (cancelled) return;
        setLoadError(null);
        setSecurityTargets(res.targets, res.skillPacks);
        if (res.targets.length > 0) {
          setSelectedTargetId((prev) => {
            const existing = res.targets.find((t) => t.targetId === prev);
            if (existing) return prev;
            const first = res.targets[0]!;
            setSelectedSkillPacks(first.defaultSkillPacks);
            return first.targetId;
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load targets from the backend.',
        );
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
      });

      resetSecuritySessionState();
      ingestSecurityEvent({
        id: `local-init-${response.sessionId}`,
        sessionId: response.sessionId,
        sequenceNumber: 0,
        eventType: response.status === 'queued' ? 'AUDIT_QUEUED' : 'AUDIT_STARTED',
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
        githubRepo: regGithubRepo.trim() || undefined,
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
      setSecurityTargets(nextTargets, security.skillPacks);
      handleSelectTarget(res.target);
      showToast(`Registered target "${res.target.displayName}"`);
      setTab('audit');
    } catch (err) {
      setRegisterError(
        err instanceof Error ? err.message : 'Failed to register target manifest.',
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
      maxWidthClassName="max-w-[46rem]"
    >
      <div className="mb-4 flex gap-1 border-b border-zinc-800/80 pb-3">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            tab === 'audit'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Registered Targets
        </button>
        <button
          type="button"
          onClick={() => setTab('register')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            tab === 'register'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
          }`}
        >
          <PlusCircle className="h-3.5 w-3.5" />
          Register Product Target
        </button>
      </div>

      {loadError && (
        <div className="mb-4">
          <InlineAlert tone="danger">Could not load targets: {loadError}</InlineAlert>
        </div>
      )}

      {tab === 'audit' ? (
        <form onSubmit={handleStartAudit} className="space-y-4">
          <div>
            <label className="mb-2 block text-[0.75rem] font-medium text-zinc-400">
              Product Target (antflow.target.json)
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              {targets.map((target) => {
                const selected = target.targetId === selectedTargetId;
                return (
                  <button
                    key={target.targetId}
                    type="button"
                    onClick={() => handleSelectTarget(target)}
                    className={`rounded-md border p-2.5 text-left transition-colors ${
                      selected
                        ? 'border-zinc-400 bg-zinc-900 text-zinc-100'
                        : 'border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-medium">{target.displayName}</span>
                      <span className="font-mono text-[0.6875rem] uppercase text-zinc-500">
                        {target.language}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[0.6875rem] text-zinc-500">
                      {target.repoRef}
                    </p>
                    {(target.bugCount !== undefined || target.decoyCount !== undefined) && (
                      <p className="mt-1 text-[0.6875rem] text-zinc-400 tabular-nums">
                        {target.bugCount ?? 0} vulns · {target.decoyCount ?? 0} decoys
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
            {activeTarget?.language === 'other' && (
              <p className="mt-2 flex items-center gap-1.5 text-[0.75rem] text-amber-400">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                Dynamic Docker verification supports Node.js/TS and Python only. This target will
                run Security Graphify + Recon and report <code className="font-mono">UNSUPPORTED_RUNTIME</code>.
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-[0.75rem] font-medium text-zinc-400">
                Audit Scope
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setAuditScope('full_service')}
                  className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    auditScope === 'full_service'
                      ? 'border-zinc-400 bg-zinc-900 text-zinc-100'
                      : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Full Service (TT-77)
                </button>
                <button
                  type="button"
                  onClick={() => setAuditScope('diff_scoped')}
                  className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    auditScope === 'diff_scoped'
                      ? 'border-zinc-400 bg-zinc-900 text-zinc-100'
                      : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  PR / Diff Scope
                </button>
              </div>
            </div>

            {auditScope === 'diff_scoped' && (
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-[0.75rem] font-medium text-zinc-400">
                  <GitBranch className="h-3 w-3" /> Base Ref
                </label>
                <input
                  type="text"
                  value={baseRef}
                  onChange={(e) => setBaseRef(e.target.value)}
                  placeholder="main"
                  className={INPUT_CLASS}
                />
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-[0.75rem] font-medium text-zinc-400">
              <Layers className="h-3 w-3" /> Domain Skill Packs
            </label>
            <div className="space-y-1.5">
              {skillPacks.map((pack) => {
                const checked = selectedSkillPacks.includes(pack.id);
                return (
                  <label
                    key={pack.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 text-xs transition-colors ${
                      checked
                        ? 'border-zinc-600 bg-zinc-900 text-zinc-100'
                        : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        toggleSkillPack(pack.id, selectedSkillPacks, setSelectedSkillPacks)
                      }
                      className="mt-0.5 accent-zinc-200"
                    />
                    <span>
                      <strong className="block font-medium text-zinc-200">{pack.label}</strong>
                      <span className="text-[0.75rem] text-zinc-500">{pack.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {auditError && <InlineAlert tone="danger">{auditError}</InlineAlert>}

          <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submittingAudit || !selectedTargetId}>
              {submittingAudit ? 'Starting Audit…' : 'Launch Security Audit'}
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleRegisterTarget} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Target ID (slug) *
              </label>
              <input
                required
                value={regTargetId}
                onChange={(e) => setRegTargetId(e.target.value)}
                placeholder="wallet-ledger-svc"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Display Name *
              </label>
              <input
                required
                value={regDisplayName}
                onChange={(e) => setRegDisplayName(e.target.value)}
                placeholder="Wallet Ledger Service"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Repo Ref (Local path or internal Git HTTPS) *
              </label>
              <input
                required
                value={regRepoRef}
                onChange={(e) => setRegRepoRef(e.target.value)}
                placeholder="https://github.com/org/wallet-ledger-svc"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                GitHub Sandbox Repo (optional)
              </label>
              <input
                value={regGithubRepo}
                onChange={(e) => setRegGithubRepo(e.target.value)}
                placeholder="owner/antflow-sandbox"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Runtime Language *
              </label>
              <select
                value={regLanguage}
                onChange={(e) => setRegLanguage(e.target.value as TargetLanguage)}
                className={INPUT_CLASS}
              >
                <option value="node_ts">Node.js / TypeScript</option>
                <option value="python">Python</option>
                <option value="other">Other (Recon Only)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Base Branch *
              </label>
              <input
                required
                value={regBaseBranch}
                onChange={(e) => setRegBaseBranch(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Sandbox Env File
              </label>
              <input
                value={regEnvFile}
                onChange={(e) => setRegEnvFile(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Start Command *
              </label>
              <input
                required
                value={regStartCommand}
                onChange={(e) => setRegStartCommand(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Health URL
              </label>
              <input
                value={regHealthUrl}
                onChange={(e) => setRegHealthUrl(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Test Command *
              </label>
              <input
                required
                value={regTestCommand}
                onChange={(e) => setRegTestCommand(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[0.75rem] font-medium text-zinc-400">
              Default Skill Packs
            </label>
            <div className="flex flex-wrap gap-1.5">
              {skillPacks.map((pack) => {
                const active = regSkillPacks.includes(pack.id);
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => toggleSkillPack(pack.id, regSkillPacks, setRegSkillPacks)}
                    className={`rounded-md border px-2.5 py-1 text-[0.75rem] font-medium transition-colors ${
                      active
                        ? 'border-zinc-400 bg-zinc-800 text-zinc-100'
                        : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {pack.label}
                  </button>
                );
              })}
            </div>
          </div>

          {registerError && <InlineAlert tone="danger">{registerError}</InlineAlert>}

          <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submittingTarget}>
              {submittingTarget ? 'Registering…' : 'Register Target'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
