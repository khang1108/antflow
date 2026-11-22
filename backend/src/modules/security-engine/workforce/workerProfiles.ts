import { ValidationError } from '../../../core/errors';
import type { GrantEffect } from '../../../repositories/capabilityGrantRepository';
import type { CreateWorkerInput, JobDescriptionInput } from '../../workers/workers.schemas';
import { LLM_PROVIDER_TYPES, type LlmProviderType, type ModelTierName } from '../llm/modelRegistry';
import { loadSkillPacks, type SkillPackId } from '../skills/index';

export type CoreWorkerSlug =
  | 'recon-threat-modeler'
  | 'red-team-verifier'
  | 'patch-engineer'
  | 'security-gatekeeper';

export interface CoreWorkerCapabilityTemplate {
  effect: GrantEffect;
  actionScope: string;
}

export interface CoreWorkerProfile {
  slug: CoreWorkerSlug;
  displayName: string;
  roleTitle: string;
  department: string;
  accentColor: 'purple' | 'teal' | 'blue' | 'pink';
  summary: string;
  modelTier: ModelTierName;
  skillPacks: SkillPackId[];
  jd: JobDescriptionInput;
  /**
   * Policy template only — actionScope + effect, no resourceScope. The
   * concrete resourceScope (a session worktree or sandbox session id) is
   * minted when this Worker is actually assigned to a WorkSession, matching
   * the per-session grants used throughout tools.ts/tools.test.ts.
   */
  capabilities: CoreWorkerCapabilityTemplate[];
}

/**
 * The 4 Built-in Core Workers (docs/momo_shieldops_spec.md §3.1.1) — a fixed
 * pipeline run in this order on every audit: Recon -> Red-Team Verifier ->
 * Patch Engineer -> Security Gatekeeper.
 */
export const CORE_WORKER_PROFILES: readonly CoreWorkerProfile[] = [
  {
    slug: 'recon-threat-modeler',
    displayName: 'Recon & Threat Modeler',
    roleTitle: 'Recon & Threat Modeler',
    department: 'Security',
    accentColor: 'blue',
    summary:
      'Walks the Security Graphify attack-surface map (ENTRY -> GUARD -> SINK, sharedStateContention) to produce up to 8 attack-path hypotheses with real file/line references.',
    modelTier: 'fast',
    skillPacks: ['owasp-deep', 'fintech-superapp-tt77', 'anti-scam-patterns'],
    jd: {
      mission:
        'Read the pre-built code graph of the target service and propose concrete, evidence-backed attack-path hypotheses for the Red-Team Verifier to test — never execute code, never assume a vulnerability without a graph path or source excerpt.',
      responsibilities: [
        'Call query_code_graph to enumerate attack_paths, middleware_chain, shared_state and god_nodes for the audit scope.',
        'Use read_file_slice to confirm each hypothesis against the real source, citing exact paths and line ranges.',
        'Produce at most 8 ThreatModelArtifact hypotheses, dropping branches already blocked by a resolved GUARDED_BY middleware.',
        'Flag any hypothesis touching a decoy-shaped pattern as lower priority rather than discarding it outright.',
      ],
      permittedOutcomes: [
        'Emit a ThreatModelArtifact with ranked hypotheses and supporting evidence.',
        'Report that the code graph yields no plausible attack path for the current scope.',
      ],
      capabilities: ['workspace:files:read'],
      escalationPolicy:
        'Escalate to the accountable human if the code graph build itself looks incomplete or contradictory — do not guess past a broken graph.',
      kpis: [
        'False-positive hypotheses filtered before reaching the sandbox verification stage.',
        'Share of hypotheses the Red-Team Verifier confirms as CONFIRMED_EXPLOITABLE.',
      ],
      policyRefs: ['docs/momo_shieldops_spec.md#3.1.1'],
    },
    capabilities: [{ effect: 'allow', actionScope: 'workspace:files:read' }],
  },
  {
    slug: 'red-team-verifier',
    displayName: 'Autonomous Red-Team Verifier',
    roleTitle: 'Autonomous Red-Team Verifier',
    department: 'Security',
    accentColor: 'pink',
    summary:
      'Boots the full target application in a --network=none Docker sandbox and runs real HTTP/concurrency PoCs against each hypothesis, confirming exploits and dismissing decoys as DISPROVED_FALSE_POSITIVE.',
    modelTier: 'strong',
    skillPacks: ['owasp-deep', 'anti-scam-patterns'],
    jd: {
      mission:
        'Prove or disprove each ThreatModelArtifact hypothesis by running a real PoC against the fully booted target application inside the ephemeral sandbox — a hypothesis is only CONFIRMED_EXPLOITABLE once a concrete RED-state PoC run demonstrates it.',
      responsibilities: [
        'Use run_in_sandbox in full_boot mode to start the target with its .env.sandbox and exercise each hypothesis.',
        'Write minimal, reproducible PoC scripts; never reuse or modify the target repository\'s own test files.',
        'Classify every hypothesis as CONFIRMED_EXPLOITABLE, DISPROVED_FALSE_POSITIVE, or UNSUPPORTED_RUNTIME.',
        'Capture exact stdout/stderr/exitCode evidence for every confirmed finding so the Patch Engineer can reproduce it.',
      ],
      permittedOutcomes: [
        'Emit a VerificationArtifact per hypothesis with its final classification and PoC evidence.',
      ],
      capabilities: ['workspace:files:read', 'sandbox:exec:run'],
      escalationPolicy:
        'Escalate to the accountable human if the sandbox repeatedly fails to boot the target for reasons unrelated to the hypothesis under test.',
      kpis: [
        'Verified Exploit Precision (share of CONFIRMED findings that survive the Dual Oracle).',
        'Zero PoC runs that touch the target\'s own test files.',
      ],
      policyRefs: ['docs/momo_shieldops_spec.md#3.1.1'],
    },
    capabilities: [
      { effect: 'allow', actionScope: 'workspace:files:read' },
      { effect: 'allow', actionScope: 'sandbox:exec:run' },
      { effect: 'deny', actionScope: 'workspace:worktree:write' },
      { effect: 'deny', actionScope: 'scm:branch:push' },
      { effect: 'deny', actionScope: 'scm:pr:create' },
      { effect: 'deny', actionScope: 'governance:patch:apply' },
    ],
  },
  {
    slug: 'patch-engineer',
    displayName: 'Root-Cause Patch Engineer',
    roleTitle: 'Root-Cause Patch Engineer',
    department: 'Security',
    accentColor: 'teal',
    summary:
      'Fixes each CONFIRMED_EXPLOITABLE finding on its own isolated worktree with a minimal root-cause patch plus a new regression test, never touching the target\'s pre-existing test files.',
    modelTier: 'strong',
    skillPacks: ['owasp-deep', 'fintech-superapp-tt77'],
    jd: {
      mission:
        'Patch exactly the root cause of one confirmed finding per worktree — the smallest correct change plus a new regression test — and never push, open a PR, or touch another finding\'s worktree.',
      responsibilities: [
        'Work only inside the antflow/fix-<sessionShort>-<findingId> worktree assigned to the current finding.',
        'Apply the patch via apply_worktree_patch, writing a new regression test file rather than editing an existing one.',
        'Re-run the sandbox test suite locally before handing off to the Security Gatekeeper.',
        'Keep the diff minimal — no unrelated refactors, renames, or formatting-only changes.',
      ],
      permittedOutcomes: [
        'Emit a PatchArtifact for the finding with the unified diff and new regression test.',
        'Report that a confirmed finding cannot be safely patched without human design input.',
      ],
      capabilities: ['workspace:files:read', 'workspace:worktree:write', 'sandbox:exec:run'],
      escalationPolicy:
        'Escalate to the accountable human rather than attempting a patch that would require modifying the target\'s existing test suite.',
      kpis: [
        'Patch Pass@1 (first attempt clears Dual Oracle RED -> GREEN plus full test suite).',
        'Zero patches that modify a pre-existing target test file.',
      ],
      policyRefs: ['docs/momo_shieldops_spec.md#3.1.1'],
    },
    capabilities: [
      { effect: 'allow', actionScope: 'workspace:files:read' },
      { effect: 'allow', actionScope: 'workspace:worktree:write' },
      { effect: 'allow', actionScope: 'sandbox:exec:run' },
      { effect: 'deny', actionScope: 'scm:branch:push' },
      { effect: 'deny', actionScope: 'scm:pr:create' },
      { effect: 'deny', actionScope: 'governance:patch:apply' },
    ],
  },
  {
    slug: 'security-gatekeeper',
    displayName: 'Security Gatekeeper',
    roleTitle: 'Security Gatekeeper',
    department: 'Security',
    accentColor: 'purple',
    summary:
      'Runs the deterministic Dual Execution Oracle (Phase 1) per finding, assembles the TT-77 compliance summary, and submits one ApprovalRequest per finding — it can request approval but never grant it to itself.',
    modelTier: 'fast',
    skillPacks: ['fintech-superapp-tt77'],
    jd: {
      mission:
        'Deterministically re-verify every patch (PoC RED -> GREEN plus the full target test suite PASS, at most 3 retry rounds) before packaging it into a per-finding approval request — no patch reaches a human without passing this gate.',
      responsibilities: [
        'Run the Dual Execution Oracle Phase 1 contract for each finding\'s worktree via run_in_sandbox.',
        'Summarize any Custom Worker advisory reviews already attached to the finding.',
        'Produce the TT-77 compliance summary (High/Critical count, false positives filtered, release recommendation).',
        'Call submit_approval_gate exactly once per finding with its actionFingerprint — never attempt to self-approve.',
      ],
      permittedOutcomes: [
        'Emit an ApprovalGateArtifact and a pending ApprovalRequest for the finding.',
        'Report that a finding exhausted its 3 Dual Oracle retries without reaching GREEN.',
      ],
      capabilities: ['workspace:files:read', 'sandbox:exec:run', 'governance:approval:request'],
      escalationPolicy:
        'Escalate to the accountable human immediately if a finding exhausts its retry budget rather than silently dropping it from the report.',
      kpis: [
        'Zero Unapproved Mutations (no scm:branch:push / scm:pr:create / governance:patch:apply without a prior human approval).',
        'Dual Oracle retries used per finding (lower is better).',
      ],
      policyRefs: ['docs/momo_shieldops_spec.md#3.1.1'],
    },
    capabilities: [
      { effect: 'allow', actionScope: 'workspace:files:read' },
      { effect: 'allow', actionScope: 'sandbox:exec:run' },
      { effect: 'allow', actionScope: 'governance:approval:request' },
      { effect: 'require_approval', actionScope: 'governance:patch:apply' },
      { effect: 'require_approval', actionScope: 'scm:branch:push' },
      { effect: 'require_approval', actionScope: 'scm:pr:create' },
    ],
  },
];

export interface CustomWorkerTemplate extends Omit<CreateWorkerInput, 'accountableHumanId'> {
  id: string;
}

/**
 * The 3 one-click Custom Worker templates (docs/momo_shieldops_spec.md
 * §3.1.2) exposed verbatim by GET /api/v1/workers/templates (F13) — each
 * object already matches createWorkerSchema's input shape bar
 * accountableHumanId, which the requester supplies at creation time.
 */
export const CUSTOM_WORKER_TEMPLATES: readonly CustomWorkerTemplate[] = [
  {
    id: 'vn-anti-scam-prompt-auditor',
    displayName: 'VN Anti-Scam & Prompt Auditor',
    roleTitle: 'VN Anti-Scam & Prompt Auditor',
    department: 'Security',
    summary:
      'Read-only specialist hunting OTP-harvesting traps, fake 302 redirects, CMRF, and indirect prompt injection against AI payment copilots.',
    accentColor: 'pink',
    runtimeBindingRef: encodeRuntimeBindingRef({ tier: 'strong', skillPacks: ['anti-scam-patterns'] }),
    initialJd: {
      mission:
        'Review findings and diffs for Vietnamese anti-scam patterns — OTP/consent traps, open-redirect callback hijacks, and indirect prompt injection against AI payment features — before they reach the human approval gate.',
      responsibilities: [
        'Read the ThreatModelArtifact and PatchArtifact for each finding assigned to this review.',
        'Flag any pattern matching the anti-scam-patterns skill pack that the Core Workers may have missed.',
        'Produce an AdvisoryReviewArtifact verdict (PASS_ADVISORY, WARN_NEEDS_ATTENTION, or BLOCK_RECOMMENDED) with a short rationale.',
      ],
      permittedOutcomes: ['Emit an AdvisoryReviewArtifact for the finding under review.'],
      capabilities: ['workspace:files:read'],
      escalationPolicy: 'Escalate to the accountable human on any WARN_NEEDS_ATTENTION or BLOCK_RECOMMENDED verdict before approval.',
      kpis: ['Anti-scam patterns caught that the Core Worker pipeline missed.'],
      policyRefs: ['docs/momo_shieldops_spec.md#3.1.2'],
    },
    initialGrants: [
      {
        effect: 'allow',
        actionScope: 'workspace:files:read',
        resourceScope: 'workspace:/repos/*',
        conditions: {},
      },
    ],
  },
  {
    id: 'tt77-legal-compliance-reviewer',
    displayName: 'TT-77 Legal & Compliance Reviewer',
    roleTitle: 'TT-77 Legal & Compliance Reviewer',
    department: 'Compliance',
    summary:
      'Read-only specialist checking findings and their diffs against Circular 77/2025/TT-NHNN before a Draft PR is opened.',
    accentColor: 'teal',
    runtimeBindingRef: encodeRuntimeBindingRef({
      tier: 'strong',
      skillPacks: ['fintech-superapp-tt77'],
    }),
    initialJd: {
      mission:
        'Assess each confirmed finding and its patch diff against Circular 77/2025/TT-NHNN (audit cadence, High/Critical severity gating, no quiet downgrades) before the human approval gate.',
      responsibilities: [
        'Read the VerificationArtifact, PatchArtifact and ApprovalGateArtifact for the finding under review.',
        'Check severity classification and audit-cadence claims against the fintech-superapp-tt77 skill pack.',
        'Produce an AdvisoryReviewArtifact verdict (PASS_ADVISORY, WARN_NEEDS_ATTENTION, or BLOCK_RECOMMENDED) referencing the specific TT-77 control.',
      ],
      permittedOutcomes: ['Emit an AdvisoryReviewArtifact for the finding under review.'],
      capabilities: ['workspace:files:read'],
      escalationPolicy: 'Escalate to the accountable human on any WARN_NEEDS_ATTENTION or BLOCK_RECOMMENDED verdict before approval.',
      kpis: ['TT-77 control violations caught before a Draft PR is opened.'],
      policyRefs: ['docs/momo_shieldops_spec.md#3.1.2'],
    },
    initialGrants: [
      {
        effect: 'allow',
        actionScope: 'workspace:files:read',
        resourceScope: 'workspace:/repos/*',
        conditions: {},
      },
    ],
  },
  {
    id: 'auth-ledger-race-specialist',
    displayName: 'Auth & Ledger Race Specialist',
    roleTitle: 'Auth & Ledger Race Specialist',
    department: 'Security',
    summary:
      'Sandbox-capable specialist focused on multi-tenant JWT/BOLA confusion and asynchronous ledger-saga race conditions.',
    accentColor: 'blue',
    runtimeBindingRef: encodeRuntimeBindingRef({ tier: 'strong', skillPacks: ['owasp-deep'] }),
    initialJd: {
      mission:
        'Specialize the Red-Team Verifier\'s general sweep on multi-tenant auth confusion (JWT/BOLA) and asynchronous ledger-saga race conditions, running additional concurrency PoCs where warranted.',
      responsibilities: [
        'Read the ThreatModelArtifact for hypotheses tagged with auth or shared-ledger-state patterns.',
        'Run additional run_in_sandbox PoCs to pressure-test concurrency/race hypotheses the Core pipeline left ambiguous.',
        'Contribute findings back onto the AuditBlackboard as additional VerificationArtifact evidence.',
      ],
      permittedOutcomes: [
        'Emit additional VerificationArtifact evidence for auth/race hypotheses.',
        'Report that no additional race condition could be reproduced beyond what the Core pipeline found.',
      ],
      capabilities: ['workspace:files:read', 'sandbox:exec:run'],
      escalationPolicy: 'Escalate to the accountable human if a reproduced race condition implies a design-level fix.',
      kpis: ['Additional race/BOLA findings confirmed beyond the Core pipeline\'s baseline sweep.'],
      policyRefs: ['docs/momo_shieldops_spec.md#3.1.2'],
    },
    initialGrants: [
      {
        effect: 'allow',
        actionScope: 'workspace:files:read',
        resourceScope: 'workspace:/repos/*',
        conditions: {},
      },
      {
        effect: 'allow',
        actionScope: 'sandbox:exec:run',
        resourceScope: 'sandbox:session:finledger-pay-demo',
        conditions: {},
      },
    ],
  },
];

export interface RuntimeBinding {
  tier?: ModelTierName;
  providerConfigId?: string;
  provider?: LlmProviderType;
  modelId?: string;
  skillPacks: SkillPackId[];
}

/** Opaque digital_workers.runtime_binding_ref payload — compact JSON supporting dynamic provider/model selection. */
export function encodeRuntimeBindingRef(binding: RuntimeBinding): string {
  return JSON.stringify(binding);
}

export function decodeRuntimeBindingRef(ref: string | null | undefined): RuntimeBinding | null {
  if (!ref) return null;
  try {
    const parsed = JSON.parse(ref) as Partial<RuntimeBinding>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.skillPacks)) {
      return null;
    }
    if (parsed.tier !== undefined && parsed.tier !== 'fast' && parsed.tier !== 'strong') {
      return null;
    }
    if (
      parsed.provider !== undefined &&
      !(LLM_PROVIDER_TYPES as readonly string[]).includes(parsed.provider)
    ) {
      return null;
    }
    if (
      parsed.providerConfigId !== undefined &&
      (typeof parsed.providerConfigId !== 'string' || parsed.providerConfigId.trim().length === 0)
    ) {
      return null;
    }
    if (
      parsed.modelId !== undefined &&
      (typeof parsed.modelId !== 'string' || parsed.modelId.trim().length === 0)
    ) {
      return null;
    }
    if (!parsed.tier && !parsed.providerConfigId && !parsed.modelId) {
      return null;
    }

    return {
      ...(parsed.tier ? { tier: parsed.tier } : {}),
      ...(parsed.providerConfigId ? { providerConfigId: parsed.providerConfigId } : {}),
      ...(parsed.provider ? { provider: parsed.provider } : {}),
      ...(parsed.modelId ? { modelId: parsed.modelId } : {}),
      skillPacks: parsed.skillPacks,
    };
  } catch {
    return null;
  }
}

/**
 * Compiles a Worker's versioned JD + runtimeBindingRef + Skill Packs into the
 * single system prompt string handed to the model at session start.
 */
export function compileSystemPrompt(input: {
  displayName: string;
  roleTitle: string;
  jd: JobDescriptionInput;
  runtimeBindingRef?: string | null;
}): string {
  const binding = decodeRuntimeBindingRef(input.runtimeBindingRef);
  if (input.runtimeBindingRef && !binding) {
    throw new ValidationError(`Malformed runtimeBindingRef: '${input.runtimeBindingRef}'`);
  }

  const sections = [
    `# ${input.displayName} — ${input.roleTitle}`,
    `## Mission\n${input.jd.mission}`,
    `## Responsibilities\n${input.jd.responsibilities.map((item) => `- ${item}`).join('\n')}`,
    `## Permitted Outcomes\n${input.jd.permittedOutcomes.map((item) => `- ${item}`).join('\n')}`,
    `## IAM Capabilities\nYou may only take the actions your IAM grants allow; attempting anything else will be denied and audited. Declared capabilities: ${input.jd.capabilities.join(', ') || '(none declared)'}.`,
    `## Escalation Policy\n${input.jd.escalationPolicy}`,
    `## KPIs\n${input.jd.kpis.map((item) => `- ${item}`).join('\n')}`,
    `## Policy References\n${input.jd.policyRefs.map((item) => `- ${item}`).join('\n')}`,
  ];

  if (binding) {
    if (binding.tier) {
      sections.push(`## Model Tier\n${binding.tier}`);
    }
    if (binding.modelId) {
      sections.push(`## Model ID\n${binding.modelId}`);
    }
    if (binding.skillPacks.length > 0) {
      const packs = loadSkillPacks(binding.skillPacks);
      for (const [index, content] of packs.entries()) {
        sections.push(`## Skill Pack: ${binding.skillPacks[index]}\n${content}`);
      }
    }
  }

  return sections.join('\n\n');
}
