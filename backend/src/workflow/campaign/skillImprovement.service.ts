import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import type { RequestContext } from '../../core/context';
import type { Clock } from '../../core/security/ports';
import { ValidationError } from '../../core/errors';
import type { FindingCandidate } from '../../contracts/campaign';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../engine/guardrails/dataBoundary';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { WorkerModelResolver } from '../../integrations/llm/modelRegistry';
import type { CapabilityGrantRepository } from '../../platform/workers/capabilityGrant.repository';
import { ensureCoreWorker } from '../../platform/workers/coreWorkers';
import type { WorkerService } from '../../platform/workers/workers.service';
import { assertAgentToolsGranted, runAgent } from '../../workforce/harness/agentRuntime';
import type { TargetArchitectureProfileStore } from '../../platform/targets/architectureMemory';
import { loadAllAgentDefinitions } from '../../workforce/harness/definitions/agents';
import { describeSkillPacks, loadSkillPack, skillPackIds } from '../../workforce/harness/definitions/skills';
import { singlePhaseFsm } from '../../workforce/harness/engagement/engagementAgent';
import { CORE_WORKER_PROFILES } from '../../workforce/registry';
import {
  skillOverrideResolver,
  type SkillTriggerKind,
  type SkillVersionRecord,
  type SkillVersionsRepository,
  type SkillVersionStatus,
  type SkillRegressionReport,
} from '../../workforce/skills/skillVersions.repository';

export type SkillImprovementTrigger =
  | { kind: 'finding_confirmed'; ref: string; candidate: FindingCandidate }
  /**
   * Design §9 / §10.2 trigger 1: the arbiter-judge ruled a Blue patch `not_fixed`. Blue never sees the
   * judge's variants or evidence, so the trigger carries the session id and Blue's own diff only.
   */
  | { kind: 'judge_bypass'; ref: string; vulnClass: string; findingTitle: string; judgeSessionId: string; diff: string }
  /** Design §10.2 trigger 2: an engineer reported a bug the campaigns missed. */
  | { kind: 'missed_bug'; ref: string; report: { title: string; vulnClass: string; route: string | null; description: string } };

/** Runs the answer-key regression for one proposal (design §10.2); not wired since the in-repo benchmark targets were removed. */
export type SkillRegressionRunner = (ctx: RequestContext, version: SkillVersionRecord) => Promise<SkillRegressionReport>;

export interface SkillImprovementService {
  /** Fire-and-forget; at most one run per trigger ref per process. */
  trigger(ctx: RequestContext, input: { targetId: string; accountableHumanId: string; trigger: SkillImprovementTrigger }): void;
  list(ctx: RequestContext, status?: SkillVersionStatus): Promise<SkillVersionRecord[]>;
  approve(ctx: RequestContext, id: string): Promise<SkillVersionRecord>;
  reject(ctx: RequestContext, id: string): Promise<SkillVersionRecord>;
  /** Starts the answer-key regression in the background; approval stays blocked until it passes. */
  startRegression(ctx: RequestContext, id: string): Promise<SkillVersionRecord>;
  idle(): Promise<void>;
}

export interface SkillImprovementDeps {
  workers: WorkerService;
  capabilityGrantRepository: CapabilityGrantRepository;
  clock: Clock;
  resolveWorkerModel: WorkerModelResolver;
  worktreesRoot: string;
  repo: SkillVersionsRepository;
  architectureMemory: TargetArchitectureProfileStore;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  onError?: (scope: string, summary: string) => void;
  runRegression?: SkillRegressionRunner;
}

const AGENT_BY_TRIGGER: Record<SkillTriggerKind, string> = {
  finding_confirmed: 'skill-improver',
  judge_bypass: 'patch-strategy-improver',
  held_out_bypass: 'patch-strategy-improver',
  missed_bug: 'skill-improver',
};
const MAX_NOTES_PER_RUN = 3;
export const MAX_TARGET_NOTES = 40;

const proposeSchema = z.object({
  skillId: z.string().trim().min(1).max(80),
  body: z.string().trim().min(200).max(20_000),
  rationale: z.string().trim().min(20).max(1000),
  groundedIn: z.array(z.string().trim().min(3).max(200)).min(1).max(6),
});

/** What the red improver may see of a confirmed finding: shape of the attack, never credentials. */
function describeCandidate(candidate: FindingCandidate) {
  return {
    title: candidate.title,
    vulnClass: candidate.vulnClass,
    severity: candidate.severity,
    playbookId: candidate.playbookId,
    foundBy: candidate.submittedByAgent,
    requests: candidate.exploit.requests.map((r) => ({
      method: r.method,
      path: r.path,
      concurrency: r.concurrency ?? 1,
      sendsBody: r.body !== undefined,
    })),
    oracle: candidate.oracle,
    controls: candidate.controls.map((c) => ({ derivation: c.derivation, description: c.description })),
  };
}

/**
 * Design §10.2: two improvers, one per team, each triggered only by a confirmed finding (red) or a
 * held-out bypass (blue). They read skills, keep per-target notes in architecture memory, and may
 * *propose* one new skill version; a human approves it before `load_skill` serves it.
 * A proposal is approvable only after its answer-key regression passed (`startRegression`).
 */
export function createSkillImprovementService(deps: SkillImprovementDeps): SkillImprovementService {
  const inFlight = new Map<string, Promise<void>>();

  async function run(ctx: RequestContext, targetId: string, accountableHumanId: string, trigger: SkillImprovementTrigger) {
    const agentName = AGENT_BY_TRIGGER[trigger.kind];
    const agent = loadAllAgentDefinitions().get(agentName);
    if (!agent) throw new ValidationError(`Agent '${agentName}' is not defined`);
    const profile = CORE_WORKER_PROFILES.find((p) => p.roleTitle === agent.frontmatter.owner_worker);
    if (!profile) throw new ValidationError(`Agent owner '${agent.frontmatter.owner_worker}' is not a core worker role`);
    const worker = await ensureCoreWorker(deps.workers, ctx, profile.slug, accountableHumanId, { workspaceRoot: deps.worktreesRoot });
    const nowIso = deps.clock.now().toISOString();
    const grants = await deps.capabilityGrantRepository.listEffectiveByWorker(ctx.orgId, worker.id, nowIso);
    assertAgentToolsGranted({
      agentName,
      requestedTools: agent.frontmatter.tools,
      grants,
      resourceScope: `redteam:skill:${trigger.ref}`,
      nowIso,
    });
    const resolved = await deps.resolveWorkerModel(ctx.orgId, worker.runtimeBindingRef, agent.frontmatter.effort);
    const redactor = createSecretRedactor(deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : []);
    const override = skillOverrideResolver(deps.repo, ctx.orgId);
    const team = agent.frontmatter.team;
    let notes = 0;
    let proposed = false;

    const available: ToolSet = {
      load_skill: tool({
        description: 'Load 1 to 4 skill packs by id (the org-approved version when one exists).',
        inputSchema: z.object({ skillIds: z.array(z.string().trim().min(1).max(80)).min(1).max(4) }),
        execute: async ({ skillIds }) => ({
          skills: await Promise.all(
            skillIds.map(async (id) => ({ id, content: redactor.redact((await override(id)) ?? loadSkillPack(id)) })),
          ),
        }),
      }),
      record_target_note: tool({
        description: `Keep a target-specific lesson in this target's architecture memory (max ${MAX_NOTES_PER_RUN} per run).`,
        inputSchema: z.object({ note: z.string().trim().min(10).max(300) }),
        execute: async ({ note }) => {
          if (notes >= MAX_NOTES_PER_RUN) return { recorded: false, reason: 'Note limit reached for this run' };
          const profileForTarget = deps.architectureMemory.getLatestForTarget({ orgId: ctx.orgId, targetId });
          if (!profileForTarget) return { recorded: false, reason: 'This target has no architecture memory yet' };
          const clean = redactor.redact(note);
          if (!profileForTarget.verifiedNotes.includes(clean)) {
            deps.architectureMemory.put({
              ...profileForTarget,
              verifiedNotes: [...profileForTarget.verifiedNotes, clean].slice(-MAX_TARGET_NOTES),
            });
          }
          notes += 1;
          return { recorded: true };
        },
      }),
      propose_skill_edit: tool({
        description:
          'Propose the full new markdown body for ONE existing skill pack. A security engineer reviews it; nothing changes until approved.',
        inputSchema: proposeSchema,
        execute: async (input) => {
          if (proposed) return { proposed: false, reason: 'Only one proposal per run' };
          if (!skillPackIds().includes(input.skillId)) {
            throw new Error(`Unknown skill pack '${input.skillId}'; expected one of ${skillPackIds().join(', ')}`);
          }
          const record = await deps.repo.propose({
            orgId: ctx.orgId,
            skillId: input.skillId,
            team,
            body: redactor.redact(input.body),
            rationale: redactor.redact(`${input.rationale}\n\nGrounded in: ${input.groundedIn.join('; ')}`).slice(0, 2000),
            proposedByAgent: agentName,
            triggerKind: trigger.kind,
            triggerRef: trigger.ref,
            targetId,
            nowIso: deps.clock.now().toISOString(),
          });
          proposed = true;
          return { proposed: true, version: record.version };
        },
      }),
    };
    const tools: ToolSet = {};
    for (const name of agent.frontmatter.tools) {
      const implementation = available[name];
      if (!implementation) throw new ValidationError(`Agent '${agentName}' requests unknown tool '${name}'`);
      tools[name] = implementation;
    }

    const evidence =
      trigger.kind === 'finding_confirmed'
        ? encodeUntrustedData('confirmed_finding', describeCandidate(trigger.candidate))
        : trigger.kind === 'missed_bug'
          ? encodeUntrustedData('missed_bug_report', redactor.redactObject(trigger.report))
          : encodeUntrustedData('judge_bypass', {
            vulnClass: trigger.vulnClass,
            findingTitle: trigger.findingTitle,
            judgeVerdict: 'not_fixed',
            patchDiff: redactor.redact(trigger.diff).slice(0, 8000),
          });
    await runAgent({
      model: resolved.model,
      callSettings: resolved.callSettings,
      agent,
      task: [
        `Target ${targetId}. Trigger: ${trigger.kind}.`,
        UNTRUSTED_DATA_INSTRUCTION,
        evidence,
        'Skill packs available:',
        describeSkillPacks()
          .map((s) => `- ${s.id}: ${s.label} — ${s.description}`)
          .join('\n'),
      ].join('\n'),
      tools,
      fsm: singlePhaseFsm(Object.keys(tools), ['propose_skill_edit']),
      resolveSkillOverride: override,
      extractOutput: () => null,
    });
  }

  const regressions = new Set<Promise<void>>();
  void deps.repo.failInterruptedRegressions(deps.clock.now().toISOString()).catch(() => undefined);

  return {
    async startRegression(ctx, id) {
      const started = await deps.repo.startRegression(ctx.orgId, id);
      const runner = deps.runRegression;
      const finish = (outcome: Parameters<SkillVersionsRepository['finishRegression']>[2]) =>
        deps.repo.finishRegression(ctx.orgId, id, outcome, deps.clock.now().toISOString());
      const pending = (async () => {
        if (!runner) {
          await finish({ status: 'error', report: null, error: 'No answer-key regression runner is configured (the in-repo benchmark targets were removed)' });
          return;
        }
        try {
          const report = await runner(ctx, started);
          await finish({ status: report.passed ? 'passed' : 'failed', report, error: null });
        } catch (error) {
          const summary = (error instanceof Error ? `${error.name}: ${error.message}` : 'Regression failed').slice(0, 500);
          deps.onError?.('skill.regression', summary);
          await finish({ status: 'error', report: null, error: summary }).catch(() => undefined);
        }
      })().finally(() => regressions.delete(pending));
      regressions.add(pending);
      return started;
    },
    trigger(ctx, input) {
      const key = `${ctx.orgId}:${input.trigger.kind}:${input.trigger.ref}`;
      if (inFlight.has(key)) return;
      const pending = run(ctx, input.targetId, input.accountableHumanId, input.trigger)
        .catch((error: unknown) => {
          const summary = error instanceof Error ? `${error.name}: ${error.message}` : 'Skill improvement failed';
          deps.onError?.('skill.improve', summary.slice(0, 500));
        })
        .finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    },
    list: (ctx, status) => deps.repo.list(ctx.orgId, status),
    approve: (ctx, id) => deps.repo.approve(ctx.orgId, id, ctx.actorId, deps.clock.now().toISOString()),
    reject: (ctx, id) => deps.repo.reject(ctx.orgId, id, ctx.actorId, deps.clock.now().toISOString()),
    async idle() {
      await Promise.all([...inFlight.values(), ...regressions]);
    },
  };
}
