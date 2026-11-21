import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  FileJson,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createWorkerApiPayloadSchema,
  workersApi,
  type CapabilityGrantInputDto,
  type CapabilityCatalogResponse,
  type CreateWorkerApiPayload,
  type GrantEffect,
  type OrgPrincipalDto,
} from '@/shared/api/workersApi';
import { ApiError } from '@/shared/api/httpClient';
import { cn } from '@/shared/lib/cn';
import { Modal } from '@/shared/ui/Modal';
import { WORKER_AVATAR_OPTIONS } from '@/shared/assets/workerAvatars';
import { useWorkforceStore } from '@/store/useWorkforceStore';

interface CreateWorkerModalProps {
  open: boolean;
  onClose: () => void;
}

type CreateMode = 'form' | 'json';

const ATLAS_TEMPLATE: CreateWorkerApiPayload = {
  displayName: 'Atlas',
  roleTitle: 'Digital Software Engineer',
  department: 'Engineering',
  summary: 'Dev companion for scoped coding, testing, and PR preparation.',
  accentColor: 'purple',
  runtimeBindingRef: 'codex:default',
  initialJd: {
    mission:
      'Deliver verified, test-backed changes inside isolated worktrees under human approval.',
    responsibilities: [
      'Read assigned Jira/Azure issues and repository context',
      'Implement scoped code changes and unit tests in isolated worktrees',
      'Prepare clean diffs and PR summaries for accountable developer review',
    ],
    permittedOutcomes: [
      'Local worktree commits and test execution reports',
      'Approval-gated branch push and Pull Request drafts',
    ],
    capabilities: ['TypeScript', 'React', 'Node.js', 'Vitest'],
    escalationPolicy:
      'Escalate all external SCM/PM mutations and blocked tasks to the accountable developer.',
    kpis: [
      'Unit test pass rate >= 95%',
      'Zero unauthorized secret or production access attempts',
    ],
    policyRefs: ['iam-policy.v1'],
  },
  initialGrants: [
    {
      effect: 'allow',
      actionScope: 'workspace:worktree:write',
      resourceScope: 'workspace:/repos/digital-worker-ide',
      conditions: {},
    },
    {
      effect: 'allow',
      actionScope: 'workspace:tests:run',
      resourceScope: 'workspace:/repos/digital-worker-ide',
      conditions: {},
    },
    {
      effect: 'allow',
      actionScope: 'scm:repo:read',
      resourceScope: 'scm:git3:org/digital-worker-ide',
      conditions: {},
    },
    {
      effect: 'require_approval',
      actionScope: 'scm:pr:create',
      resourceScope: 'scm:git3:org/digital-worker-ide',
      conditions: { excludeBranches: ['main', 'release/*'] },
    },
  ],
};

const SHIELDOPS_WORKER_TEMPLATES: Array<{
  id: string;
  label: string;
  badge: string;
  payload: CreateWorkerApiPayload;
}> = [
  {
    id: 'vn-antiscam-auditor',
    label: 'VN Anti-Scam & Prompt Auditor',
    badge: 'Read-Only · Fast',
    payload: {
      displayName: 'VN Anti-Scam Auditor',
      roleTitle: 'Anti-Scam & Prompt Injection Specialist',
      department: 'ShieldOps / Anti-Scam',
      summary:
        'Hunts OTP phishing redirects, JSBridge origin desync, consent polarity traps, and Indirect Prompt Injection.',
      accentColor: 'pink',
      runtimeBindingRef: 'shieldops:custom:fast|anti-scam-patterns,owasp-deep',
      initialJd: {
        mission:
          'Detect Vietnamese/English anti-scam and AI Copilot prompt-injection vectors across WebView, OAuth callbacks, and payment assistants.',
        responsibilities: [
          'Inspect OAuth/return URL validators for 302 open redirect and protocol-relative bypasses',
          'Audit AI Copilot prompts and tool bindings for Indirect Prompt Injection',
          'Emit structured AdvisoryReviewArtifact findings before Human Approval Gate',
        ],
        permittedOutcomes: ['Read-only threat hypotheses and AdvisoryReviewArtifact'],
        capabilities: ['Anti-Scam', 'Prompt Injection', 'OAuth Redirect', 'JSBridge'],
        escalationPolicy:
          'Escalate any unguarded redirect or prompt-injection path to the accountable security engineer.',
        kpis: ['Zero unverified alerts', '100% policy compliance'],
        policyRefs: ['iam-policy.v1', 'anti-scam-patterns'],
      },
      initialGrants: [
        {
          effect: 'allow',
          actionScope: 'workspace:files:read',
          resourceScope: 'workspace:/targets/*',
          conditions: {},
        },
      ],
    },
  },
  {
    id: 'tt77-compliance-reviewer',
    label: 'TT-77 Legal & Compliance Reviewer',
    badge: 'Read-Only · Fast',
    payload: {
      displayName: 'TT-77 Compliance Reviewer',
      roleTitle: 'Circular 77/2025/TT-NHNN Auditor',
      department: 'ShieldOps / Compliance',
      summary:
        'Reviews confirmed findings and unified diffs against SBV Circular 77/2025/TT-NHNN before human approval.',
      accentColor: 'teal',
      runtimeBindingRef: 'shieldops:custom:fast|fintech-superapp-tt77',
      initialJd: {
        mission:
          'Verify that High/Critical vulnerabilities, anti-downgrade controls, and 3-month assessment evidence satisfy Circular 77/2025/TT-NHNN.',
        responsibilities: [
          'Cross-check confirmed findings against TT-77/2025/TT-NHNN High/Critical blocking mandates',
          'Review proposed Git diffs and Dual Oracle evidence prior to release approval',
          'Produce AdvisoryReviewArtifact summary attached to Draft PR and TT-77 report',
        ],
        permittedOutcomes: ['AdvisoryReviewArtifact and TT-77 compliance checklist'],
        capabilities: ['TT-77/2025/TT-NHNN', 'Fintech Compliance', 'Diff Audit'],
        escalationPolicy:
          'Recommend BLOCK_RELEASE_UNTIL_MERGED for any unresolved High/Critical finding.',
        kpis: ['100% TT-77 traceability'],
        policyRefs: ['iam-policy.v1', 'TT-77/2025/TT-NHNN'],
      },
      initialGrants: [
        {
          effect: 'allow',
          actionScope: 'workspace:files:read',
          resourceScope: 'workspace:/targets/*',
          conditions: {},
        },
      ],
    },
  },
  {
    id: 'auth-ledger-race-specialist',
    label: 'Auth & Ledger Race Specialist',
    badge: 'Sandbox · Strong',
    payload: {
      displayName: 'Ledger Race Specialist',
      roleTitle: 'Auth, BOLA & Concurrency Verifier',
      department: 'ShieldOps / AppSec',
      summary:
        'Verifies multi-tenant BOLA, JWT context confusion, and cross-endpoint wallet/settlement race conditions in Docker.',
      accentColor: 'blue',
      runtimeBindingRef: 'shieldops:custom:strong|owasp-deep,fintech-superapp-tt77',
      initialJd: {
        mission:
          'Prove or disprove multi-tenant BOLA and async ledger race conditions using real full-app Docker PoCs.',
        responsibilities: [
          'Query Security Graphify sharedStateContention and attackPaths',
          'Execute concurrent HTTP PoCs inside --network=none Docker sandbox',
          'Filter out safe decoys as DISPROVED_FALSE_POSITIVE',
        ],
        permittedOutcomes: ['Verified PoC traces in isolated Docker sandbox'],
        capabilities: ['Race Conditions', 'BOLA/IDOR', 'Double-Entry Ledger', 'Docker PoC'],
        escalationPolicy:
          'Hand off confirmed exploitable findings to Patch Engineer; never push code directly.',
        kpis: ['Zero false positive PRs'],
        policyRefs: ['iam-policy.v1', 'owasp-deep'],
      },
      initialGrants: [
        {
          effect: 'allow',
          actionScope: 'workspace:files:read',
          resourceScope: 'workspace:/targets/*',
          conditions: {},
        },
        {
          effect: 'allow',
          actionScope: 'sandbox:exec:run',
          resourceScope: 'sandbox:docker:isolated',
          conditions: {},
        },
      ],
    },
  },
];

function splitLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function CreateWorkerModal({ open, onClose }: CreateWorkerModalProps) {
  const currentPrincipal = useWorkforceStore((s) => s.principal);
  const registerBackendWorker = useWorkforceStore((s) => s.registerBackendWorker);

  const [mode, setMode] = useState<CreateMode>('form');
  const [catalog, setCatalog] = useState<CapabilityCatalogResponse | null>(null);
  const [principals, setPrincipals] = useState<OrgPrincipalDto[]>([]);
  const [backendWarning, setBackendWarning] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Identity & Accountability
  const [displayName, setDisplayName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [fsu, setFsu] = useState('');
  const [bu, setBu] = useState('');
  const [avatarId, setAvatarId] = useState<string>(
    WORKER_AVATAR_OPTIONS[0]?.id ?? 'initials',
  );
  const selectedAvatar =
    WORKER_AVATAR_OPTIONS.find((opt) => opt.id === avatarId) ??
    WORKER_AVATAR_OPTIONS[0]!;
  const accentColor = selectedAvatar.accentColor;
  const [accountableHumanId, setAccountableHumanId] = useState(currentPrincipal.id);
  const [runtimeBindingRef, setRuntimeBindingRef] = useState('codex:default');
  const [summary, setSummary] = useState('');

  // Job Description v1
  const [mission, setMission] = useState('');
  const [responsibilitiesText, setResponsibilitiesText] = useState('');
  const [outcomesText, setOutcomesText] = useState('');
  const [capabilitiesCsv, setCapabilitiesCsv] = useState('');
  const [kpisText, setKpisText] = useState('');
  const [escalationPolicy, setEscalationPolicy] = useState(
    'Escalate all external mutations and policy gates to the accountable developer.',
  );
  const [policyRefsCsv, setPolicyRefsCsv] = useState('iam-policy.v1');

  // IAM Capability Grants
  const [grants, setGrants] = useState<CapabilityGrantInputDto[]>([]);
  const [showCustomGrantForm, setShowCustomGrantForm] = useState(false);
  const [draftActionScope, setDraftActionScope] = useState('mcp:tool:call');
  const [draftResourceScope, setDraftResourceScope] = useState('mcp:linear:eng-team');
  const [draftEffect, setDraftEffect] = useState<GrantEffect>('require_approval');

  // JSON Import mode
  const [jsonText, setJsonText] = useState(() =>
    JSON.stringify(ATLAS_TEMPLATE, null, 2),
  );
  const [jsonPreview, setJsonPreview] = useState<CreateWorkerApiPayload | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError(null);
    setBackendWarning(null);

    Promise.allSettled([workersApi.getCapabilityCatalog(), workersApi.listPrincipals()]).then(
      ([catalogRes, principalsRes]) => {
        if (!active) return;
        if (catalogRes.status === 'fulfilled') {
          setCatalog(catalogRes.value);
        }
        if (principalsRes.status === 'fulfilled') {
          setPrincipals(principalsRes.value.principals);
          const hasCurrent = principalsRes.value.principals.some(
            (p) => p.id === currentPrincipal.id,
          );
          if (hasCurrent) {
            setAccountableHumanId(currentPrincipal.id);
          } else if (principalsRes.value.principals[0]) {
            setAccountableHumanId(principalsRes.value.principals[0].id);
          }
        }
        if (catalogRes.status === 'rejected' || principalsRes.status === 'rejected') {
          setBackendWarning(
            'Could not load live IAM catalog/principals from backend. Sign in or ensure local API is running before creating.',
          );
        }
      },
    );

    return () => {
      active = false;
    };
  }, [open, currentPrincipal.id]);

  const toggleCatalogCapability = (
    cap: CapabilityCatalogResponse['capabilities'][number],
    checked: boolean,
  ) => {
    setError(null);
    if (checked) {
      setGrants((prev) => {
        if (prev.some((g) => g.actionScope === cap.actionScope)) return prev;
        return [
          ...prev,
          {
            effect: cap.defaultEffect,
            actionScope: cap.actionScope,
            resourceScope: cap.resourceScopeExample,
            conditions: {},
          },
        ];
      });
    } else {
      setGrants((prev) => prev.filter((g) => g.actionScope !== cap.actionScope));
    }
  };

  const updateCatalogGrant = (
    actionScope: string,
    patch: Partial<Pick<CapabilityGrantInputDto, 'effect' | 'resourceScope'>>,
  ) => {
    setGrants((prev) =>
      prev.map((g) => (g.actionScope === actionScope ? { ...g, ...patch } : g)),
    );
  };

  const handleAddCustomGrant = () => {
    setError(null);
    const action = draftActionScope.trim();
    const resource = draftResourceScope.trim();
    if (!action || !resource) {
      setError('Action scope and resource scope are both required to add an IAM grant.');
      return;
    }
    setGrants((prev) => [
      ...prev,
      {
        effect: draftEffect,
        actionScope: action,
        resourceScope: resource,
        conditions: {},
      },
    ]);
    setShowCustomGrantForm(false);
  };

  const handleRemoveGrant = (index: number) => {
    setGrants((prev) => prev.filter((_, idx) => idx !== index));
  };

  const catalogCapabilities = catalog?.capabilities ?? [];
  const catalogActionSet = new Set(catalogCapabilities.map((c) => c.actionScope));
  const groupedCapabilities = catalogCapabilities.reduce<
    Record<string, CapabilityCatalogResponse['capabilities']>
  >((acc, cap) => {
    const group = cap.connectorLabel;
    if (!acc[group]) acc[group] = [];
    acc[group].push(cap);
    return acc;
  }, {});
  const customGrants = grants
    .map((grant, index) => ({ grant, index }))
    .filter(({ grant }) => !catalogActionSet.has(grant.actionScope));

  const handleJsonFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setJsonText(content);
      setJsonPreview(null);
      setError(null);
    };
    reader.readAsText(file);
  };

  const handleValidateJson = (): CreateWorkerApiPayload | null => {
    setError(null);
    try {
      const parsedJson = JSON.parse(jsonText) as unknown;
      const validated = createWorkerApiPayloadSchema.parse(parsedJson);
      setJsonPreview(validated);
      return validated;
    } catch (err) {
      setJsonPreview(null);
      setError(err instanceof Error ? err.message : 'Invalid JSON worker configuration.');
      return null;
    }
  };

  const resetForm = () => {
    setDisplayName('');
    setRoleTitle('');
    setFsu('');
    setBu('');
    setSummary('');
    setMission('');
    setResponsibilitiesText('');
    setOutcomesText('');
    setCapabilitiesCsv('');
    setKpisText('');
    setGrants([]);
    setJsonPreview(null);
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    let payload: CreateWorkerApiPayload;
    if (mode === 'json') {
      const validated = handleValidateJson();
      if (!validated) return;
      payload = validated;
    } else {
      try {
        payload = createWorkerApiPayloadSchema.parse({
          displayName,
          roleTitle,
          department: [bu.trim(), fsu.trim()].filter(Boolean).join(' / '),
          summary,
          accentColor,
          accountableHumanId: accountableHumanId || undefined,
          runtimeBindingRef: runtimeBindingRef.trim() ? runtimeBindingRef.trim() : null,
          initialJd: {
            mission,
            responsibilities: splitLines(responsibilitiesText),
            permittedOutcomes: splitLines(outcomesText),
            capabilities: splitCsv(capabilitiesCsv),
            escalationPolicy,
            kpis: splitLines(kpisText),
            policyRefs: splitCsv(policyRefsCsv),
          },
          initialGrants: grants,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid worker form fields.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await workersApi.createWorker(payload);
      const owner =
        principals.find((p) => p.id === created.worker.accountableHumanId)?.displayName ??
        currentPrincipal.displayName;
      registerBackendWorker(created, owner, selectedAvatar.src);
      resetForm();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(`${err.code}: ${err.message}`);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to create digital worker.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa] placeholder:text-[#5c708f] focus:border-[#7c66dc] focus:outline-none';

  return (
    <Modal
      open={open}
      title="Create digital worker"
      onClose={onClose}
      maxWidthClassName="max-w-[780px]"
    >
      {/* Mode Switcher: Detailed Form vs Import JSON */}
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#26344c] pb-3">
        <div className="inline-flex rounded-lg border border-[#26344c] bg-[#0b1322] p-0.5">
          <button
            type="button"
            onClick={() => {
              setMode('form');
              setError(null);
            }}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
              mode === 'form'
                ? 'bg-[#292542] text-[#f0eaff]'
                : 'text-[#8c9eb6] hover:text-white',
            )}
          >
            Detailed form
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('json');
              setError(null);
            }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
              mode === 'json'
                ? 'bg-[#292542] text-[#f0eaff]'
                : 'text-[#8c9eb6] hover:text-white',
            )}
          >
            <FileJson className="h-3.5 w-3.5" />
            Import JSON
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {backendWarning && (
          <div className="rounded-lg border border-[#5f4a24] bg-[#2a2112] px-3 py-2 text-xs text-[#f6d38b]">
            {backendWarning}
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-[#5f3947] bg-[#3a2430] px-3 py-2 text-xs text-[#ffc2c8]">
            {error}
          </div>
        )}

        <div className="max-h-[64vh] space-y-5 overflow-y-auto pr-1">
          {mode === 'form' ? (
            <>
              {/* ShieldOps 1-Click Custom Worker Templates (U03) */}
              <section className="space-y-2.5 rounded-xl border border-[#2c436b] bg-[#101e36] p-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-bold tracking-wide text-[#9cc2ff] uppercase">
                    ShieldOps 1-Click Custom Worker Templates
                  </h3>
                  <span className="text-[10px] text-[#7e94b5]">
                    Pre-fills JD, Skill Packs &amp; IAM Grants
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {SHIELDOPS_WORKER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        const p = tpl.payload;
                        setDisplayName(p.displayName);
                        setRoleTitle(p.roleTitle);
                        setBu('ShieldOps');
                        setFsu(p.department.split('/').pop()?.trim() || 'AppSec');
                        setSummary(p.summary);
                        setRuntimeBindingRef(p.runtimeBindingRef ?? 'shieldops:custom:fast');
                        setMission(p.initialJd.mission);
                        setResponsibilitiesText(p.initialJd.responsibilities.join('\n'));
                        setOutcomesText(p.initialJd.permittedOutcomes.join('\n'));
                        setCapabilitiesCsv(p.initialJd.capabilities.join(', '));
                        setKpisText(p.initialJd.kpis.join('\n'));
                        setEscalationPolicy(p.initialJd.escalationPolicy);
                        setPolicyRefsCsv(p.initialJd.policyRefs.join(', '));
                        setGrants(p.initialGrants);
                        setJsonText(JSON.stringify(p, null, 2));
                      }}
                      className="rounded-lg border border-[#314a75] bg-[#162745] p-2.5 text-left transition hover:border-[#5a8dee] hover:bg-[#1c3359]"
                    >
                      <div className="text-xs font-semibold text-[#edf3ff]">
                        {tpl.label}
                      </div>
                      <div className="mt-1 text-[10px] font-medium text-[#8fb4ec]">
                        {tpl.badge}
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Section 1: Identity & Accountability */}
              <section className="space-y-3 rounded-xl border border-[#26344c] bg-[#0e1729]/70 p-4">
                <h3 className="text-xs font-bold tracking-wide text-[#cfdcf0] uppercase">
                  1. Identity &amp; Accountability
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    <span>
                      Worker name <span className="text-[#f87171]">*</span>
                    </span>
                    <input
                      required
                      maxLength={80}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Atlas"
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    <span>
                      Role title <span className="text-[#f87171]">*</span>
                    </span>
                    <input
                      required
                      maxLength={100}
                      value={roleTitle}
                      onChange={(e) => setRoleTitle(e.target.value)}
                      placeholder="e.g. Digital Software Engineer"
                      className={inputClass}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    <span>
                      BU <span className="text-[#f87171]">*</span>
                    </span>
                    <input
                      required
                      maxLength={40}
                      value={bu}
                      onChange={(e) => setBu(e.target.value)}
                      placeholder="e.g. GEU, C99"
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    <span>
                      FSU <span className="text-[#f87171]">*</span>
                    </span>
                    <input
                      required
                      maxLength={40}
                      value={fsu}
                      onChange={(e) => setFsu(e.target.value)}
                      placeholder="e.g. FDS, SME"
                      className={inputClass}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    Accountable human
                    {principals.length > 0 ? (
                      <select
                        value={accountableHumanId}
                        onChange={(e) => setAccountableHumanId(e.target.value)}
                        className={inputClass}
                      >
                        {principals.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.displayName} ({p.email})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={currentPrincipal.displayName}
                        disabled
                        className={cn(inputClass, 'opacity-70')}
                      />
                    )}
                  </label>

                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    Runtime binding (optional)
                    <input
                      maxLength={120}
                      value={runtimeBindingRef}
                      onChange={(e) => setRuntimeBindingRef(e.target.value)}
                      placeholder="e.g. codex:default"
                      className={inputClass}
                    />
                  </label>

                <div className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                  <span>Avatar ({selectedAvatar.label})</span>
                  <div className="flex max-h-28 flex-wrap items-center gap-2 overflow-y-auto rounded-lg border border-[#26344c] bg-[#0b1322] p-2">
                    {WORKER_AVATAR_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAvatarId(opt.id)}
                        title={opt.label}
                        className={cn(
                          'flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-[#121e34] p-0.5 transition-all',
                          avatarId === opt.id
                            ? 'border-[#9c82ff] ring-2 ring-[#9c82ff]/40 scale-105'
                            : 'border-[#2b3b55] opacity-75 hover:opacity-100',
                        )}
                      >
                        {opt.src ? (
                          <img
                            src={opt.src}
                            alt={opt.label}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="text-[11px] font-bold text-[#93c5fd]">
                            {(displayName.trim() || 'DW').slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
                </div>

                <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                  Profile summary
                  <input
                    maxLength={500}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="Short overview shown on the Workforce card..."
                    className={inputClass}
                  />
                </label>
              </section>

              {/* Section 2: Job Description v1 */}
              <section className="space-y-3 rounded-xl border border-[#26344c] bg-[#0e1729]/70 p-4">
                <h3 className="text-xs font-bold tracking-wide text-[#cfdcf0] uppercase">
                  2. Job Description
                </h3>
                <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                  <span>
                    Mission <span className="text-[#f87171]">*</span>
                  </span>
                  <textarea
                    required
                    rows={2}
                    maxLength={1000}
                    value={mission}
                    onChange={(e) => setMission(e.target.value)}
                    placeholder="Primary business mission and scope of this digital worker..."
                    className={inputClass}
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    Responsibilities (one per line)
                    <textarea
                      rows={3}
                      value={responsibilitiesText}
                      onChange={(e) => setResponsibilitiesText(e.target.value)}
                      placeholder={'Read Jira/Azure issue context\nWrite unit tests in worktree'}
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    Permitted outcomes (one per line)
                    <textarea
                      rows={3}
                      value={outcomesText}
                      onChange={(e) => setOutcomesText(e.target.value)}
                      placeholder={'Local diff & test report\nApproval-gated PR draft'}
                      className={inputClass}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    Expected capabilities (comma-separated)
                    <input
                      value={capabilitiesCsv}
                      onChange={(e) => setCapabilitiesCsv(e.target.value)}
                      placeholder="TypeScript, Vitest, Git"
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    Policy refs (comma-separated)
                    <input
                      value={policyRefsCsv}
                      onChange={(e) => setPolicyRefsCsv(e.target.value)}
                      placeholder="iam-policy.v1"
                      className={inputClass}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    KPI targets (one per line)
                    <textarea
                      rows={2}
                      value={kpisText}
                      onChange={(e) => setKpisText(e.target.value)}
                      placeholder="Test pass rate >= 95%"
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
                    Escalation policy
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={escalationPolicy}
                      onChange={(e) => setEscalationPolicy(e.target.value)}
                      className={inputClass}
                    />
                  </label>
                </div>
              </section>

              {/* Section 3: IAM Capability Grants (GitHub-style permission checkboxes) */}
              <section className="space-y-3 rounded-xl border border-[#26344c] bg-[#0e1729]/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold tracking-wide text-[#cfdcf0] uppercase">
                    3. IAM Capability Grants ({grants.length} selected)
                  </h3>
                </div>

                {/* ShieldOps 7-Tool Policy Guardrails (locked hard_deny & approval_ceiling) */}
                <div className="space-y-2 rounded-lg border border-[#243652] bg-[#0b1322] p-3 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#c5d6ee]">
                      ShieldOps 7-Tool ACI &amp; Platform Guardrails
                    </span>
                    <span className="text-[10px] text-[#7f91ad]">
                      Enforced by backend IAM (cannot be bypassed by UI)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono text-[10px] text-[#9eb2cc]">
                    {[
                      'query_code_graph',
                      'list_repo_tree',
                      'search_code',
                      'read_file_slice',
                      'run_in_sandbox',
                      'apply_worktree_patch',
                      'submit_approval_gate',
                    ].map((toolName) => (
                      <span
                        key={toolName}
                        className="rounded border border-[#253653] bg-[#101a2e] px-1.5 py-0.5"
                      >
                        {toolName}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2">
                    <div className="flex items-center justify-between rounded border border-[#5f3947] bg-[#2a1a24]/60 px-2.5 py-1.5 text-[10px]">
                      <span className="font-mono text-[#ffc2c8]">
                        infra:prod:mutate · secrets:raw:read · sandbox:network:egress
                      </span>
                      <span className="ml-2 shrink-0 rounded bg-[#5f3947] px-1.5 py-0.5 font-semibold text-[#ffe2e5]">
                        hard_deny (locked)
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded border border-[#614a1e] bg-[#3b2d12]/50 px-2.5 py-1.5 text-[10px]">
                      <span className="font-mono text-[#fde68a]">
                        scm:branch:push · scm:pr:create · governance:patch:apply
                      </span>
                      <span className="ml-2 shrink-0 rounded bg-[#614a1e] px-1.5 py-0.5 font-semibold text-[#fef3c7]">
                        approval_ceiling (locked)
                      </span>
                    </div>
                  </div>
                </div>

                {Object.keys(groupedCapabilities).length > 0 ? (
                  <div className="space-y-3">
                    {Object.entries(groupedCapabilities).map(([groupLabel, caps]) => (
                      <div
                        key={groupLabel}
                        className="overflow-hidden rounded-lg border border-[#26344c] bg-[#0b1322]"
                      >
                        <div className="border-b border-[#1d2a40] bg-[#101a2e] px-3 py-1.5 text-[11px] font-semibold text-[#9eb2cc]">
                          {groupLabel}
                        </div>
                        <div className="divide-y divide-[#1a2538]">
                          {caps.map((cap) => {
                            const activeGrant = grants.find(
                              (g) => g.actionScope === cap.actionScope,
                            );
                            const isChecked = Boolean(activeGrant);
                            const approvalLocked =
                              cap.maxDelegableEffect === 'require_approval';

                            return (
                              <div key={cap.actionScope} className="px-3 py-2.5">
                                <div className="flex items-start justify-between gap-3">
                                  <label className="flex cursor-pointer items-start gap-2.5">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={(e) =>
                                        toggleCatalogCapability(cap, e.target.checked)
                                      }
                                      className="mt-0.5 h-4 w-4 rounded border-[#384761] bg-[#0d1729] accent-[#8e74f6]"
                                    />
                                    <div className="space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-xs font-medium text-[#e4ecfa]">
                                          {cap.label}
                                        </span>
                                        <code className="rounded bg-[#162238] px-1.5 py-0.5 text-[10px] text-[#9eb2cc]">
                                          {cap.actionScope}
                                        </code>
                                        {approvalLocked && (
                                          <span className="rounded bg-[#3b2d12] px-1.5 py-0.5 text-[10px] font-semibold text-[#fbbf24]">
                                            Approval gate
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-[#7f91ad]">
                                        {cap.description}
                                      </p>
                                    </div>
                                  </label>
                                </div>

                                {isChecked && activeGrant && (
                                  <div className="mt-2 ml-6 grid grid-cols-1 gap-2 sm:grid-cols-[175px_1fr]">
                                    <select
                                      aria-label={`Effect for ${cap.actionScope}`}
                                      value={activeGrant.effect}
                                      onChange={(e) =>
                                        updateCatalogGrant(cap.actionScope, {
                                          effect: e.target.value as GrantEffect,
                                        })
                                      }
                                      className={inputClass}
                                    >
                                      {!approvalLocked && (
                                        <option value="allow">allow</option>
                                      )}
                                      <option value="require_approval">
                                        require_approval
                                      </option>
                                      <option value="deny">deny</option>
                                    </select>
                                    <input
                                      aria-label={`Resource scope for ${cap.actionScope}`}
                                      value={activeGrant.resourceScope}
                                      onChange={(e) =>
                                        updateCatalogGrant(cap.actionScope, {
                                          resourceScope: e.target.value,
                                        })
                                      }
                                      placeholder={cap.resourceScopeExample}
                                      className={inputClass}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#7f91ad]">
                    IAM capability catalog is unavailable while disconnected. You can still add custom IAM statements below or use Import JSON.
                  </p>
                )}

                {/* Custom IAM statements (e.g. MCP or custom connectors) */}
                {customGrants.length > 0 && (
                  <ul className="space-y-1.5">
                    {customGrants.map(({ grant, index }) => (
                      <li
                        key={`${grant.actionScope}-${grant.resourceScope}-${index}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#26344c] bg-[#0b1322] px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              'rounded px-1.5 py-0.5 text-[10px] font-bold uppercase',
                              grant.effect === 'allow' && 'bg-[#133528] text-[#6ee7b7]',
                              grant.effect === 'require_approval' &&
                                'bg-[#3b2d12] text-[#fbbf24]',
                              grant.effect === 'deny' && 'bg-[#3d1c24] text-[#fca5a5]',
                            )}
                          >
                            {grant.effect}
                          </span>
                          <code className="text-[#e4ecfa]">{grant.actionScope}</code>
                          <span className="text-[#647896]">on</span>
                          <code className="truncate text-[#93c5fd]">{grant.resourceScope}</code>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveGrant(index)}
                          aria-label="Remove custom grant"
                          className="text-[#8c9eb6] hover:text-[#fca5a5]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div>
                  <button
                    type="button"
                    onClick={() => setShowCustomGrantForm((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#93c5fd] hover:text-[#bfdbfe]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {showCustomGrantForm ? 'Hide custom IAM rule' : 'Add custom IAM rule'}
                  </button>

                  {showCustomGrantForm && (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[160px_1fr_1fr_auto]">
                      <select
                        aria-label="Custom grant effect"
                        value={draftEffect}
                        onChange={(e) => setDraftEffect(e.target.value as GrantEffect)}
                        className={inputClass}
                      >
                        <option value="allow">allow</option>
                        <option value="require_approval">require_approval</option>
                        <option value="deny">deny</option>
                      </select>
                      <input
                        aria-label="Custom action scope"
                        value={draftActionScope}
                        onChange={(e) => setDraftActionScope(e.target.value)}
                        placeholder="domain:resource:verb"
                        className={inputClass}
                      />
                      <input
                        aria-label="Custom resource scope"
                        value={draftResourceScope}
                        onChange={(e) => setDraftResourceScope(e.target.value)}
                        placeholder="e.g. mcp:linear:eng-team"
                        className={inputClass}
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomGrant}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#384761] bg-[#17243a] px-3 py-2 text-xs font-semibold text-[#e4ecfa] hover:bg-[#1f314f]"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </>
          ) : (
            /* JSON Import Mode */
            <section className="space-y-3 rounded-xl border border-[#26344c] bg-[#0e1729]/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#384761] bg-[#17243a] px-3 py-1.5 text-xs font-medium text-[#e4ecfa] hover:bg-[#1f314f]">
                  <Upload className="h-3.5 w-3.5" />
                  Upload .json file
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleJsonFileUpload}
                    className="hidden"
                  />
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setJsonText(JSON.stringify(ATLAS_TEMPLATE, null, 2));
                      setJsonPreview(null);
                      setError(null);
                    }}
                    className="rounded-lg border border-[#26344c] bg-[#0b1322] px-2.5 py-1.5 text-[11px] font-medium text-[#b4c2d7] hover:text-white"
                  >
                    Load Atlas template
                  </button>
                  <button
                    type="button"
                    onClick={handleValidateJson}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#3c5073] bg-[#16233a] px-2.5 py-1.5 text-[11px] font-semibold text-[#93c5fd] hover:bg-[#1d2e4c]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Validate JSON
                  </button>
                </div>
              </div>

              <textarea
                rows={13}
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  setJsonPreview(null);
                }}
                spellCheck={false}
                className={cn(inputClass, 'w-full font-mono text-[11px] leading-relaxed')}
              />

              {jsonPreview && (
                <div className="rounded-lg border border-[#234d3d] bg-[#0f2920] px-3 py-2 text-xs text-[#9be7c4]">
                  Valid config for <strong>{jsonPreview.displayName}</strong> ({jsonPreview.roleTitle}) — JD mission +{' '}
                  <strong>{jsonPreview.initialGrants.length}</strong> IAM grant(s).
                </div>
              )}
            </section>
          )}
        </div>

        <div className="flex justify-end gap-2.5 border-t border-[#26344c] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#384761] bg-[#16233a] px-3.5 py-2 text-xs font-medium text-[#d4e0f2] hover:bg-[#1e304e]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg border border-[#8e74f6] bg-[#9c82ff] px-4 py-2 text-xs font-semibold text-[#110f24] hover:bg-[#ab95ff] disabled:opacity-50"
          >
            {submitting ? 'Creating…' : 'Create worker'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
