import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors';
import type { Clock } from '../core/security/ports';
import type { JobQueue } from '../core/queue/jobQueue';
import type { RequestContext } from '../core/context';
import { computeCommittedDiffSha256 } from '../platform/targets/findingWorktreeResolver';
import type { IncidentService } from '../workflow/incident/incidents.service';
import type { SecurityTargetsRepository } from '../platform/targets/targets.repository';
import type { RolloutController } from '../shield/rollouts/rolloutController';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import { createSecretRedactor } from '../engine/guardrails/secretRedactor';
import type { AutonomyPolicyReader } from '../workforce/roles/patch-engineer/changeClassifier';
import type { SandboxExecutor } from '../engine/sandbox/dockerSandbox';
import { createFindingWorktree } from '../platform/targets/targetRegistry';
import { freezeImpactOracle, runScenario, type ScenarioRuntime } from '../workforce/roles/arbiter/arbiter';
import { gitToplevel } from '../workflow/pipeline/03-exploit.step';
import { createGitTrustGateRepo, runTrustGate } from '../workforce/roles/arbiter/trustGate';
import { applyAndCommit, loadBenchDefinition } from './badPatchBench';
import type { ContainmentService } from '../shield/containment/containment.service';
import { deriveSignatureRule } from '../shield/containment/signature';
import { loadPublicVariants } from '../workforce/roles/arbiter/variants';

/** Scenarios shipped in `canary-scenarios/<targetId>/<name>.patch`; names are allow-listed. */
export const CANARY_SCENARIOS = ['slow-fix'] as const;
export type CanaryScenarioName = (typeof CANARY_SCENARIOS)[number];

export interface CanaryScenarioDeps {
  queue: JobQueue;
  incidents: IncidentService;
  targets: SecurityTargetsRepository;
  rollouts: Pick<RolloutController, 'start'>;
  /** Same level-1 proposal as the contain step: a rule that waits for human approval. */
  containment: Pick<ContainmentService, 'activate'>;
  autonomyPolicies: AutonomyPolicyReader;
  clock: Clock;
  sandbox?: SandboxExecutor;
  fixturesRoot: string;
  worktreesRoot: string;
  /** `.../bench/bad-patches` (exploit + impact check for the target). */
  benchRoot: string;
  /** `.../bench/canary-scenarios`. */
  scenariosRoot: string;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
}

export interface CanaryScenarioService {
  /**
   * Demo only (ANTFLOW_DEMO=1, org_admin): opens an incident whose fix is a pre-written patch that
   * really closes the vulnerability but is slow, grades it with the real Trust Gate, then starts the
   * real staging canary. The canary should roll it back on latency. Returns once the incident exists.
   */
  run(ctx: RequestContext, input: { name: string; targetId: string }): Promise<{ incidentId: string; findingId: string }>;
}

export function createCanaryScenarioService(deps: CanaryScenarioDeps): CanaryScenarioService {
  return {
    async run(ctx, input) {
      if (!(CANARY_SCENARIOS as readonly string[]).includes(input.name)) throw new NotFoundError(`Unknown canary scenario '${input.name}'`);
      const sandbox = deps.sandbox;
      if (!sandbox) throw new ConflictError('Canary scenarios need the sandbox executor, which is not configured');
      const target = await deps.targets.getByTargetId(ctx.orgId, input.targetId);
      if (!target) throw new NotFoundError(`Target '${input.targetId}' is not registered`);
      const patchFile = resolveContainedPath(deps.scenariosRoot, `${input.targetId}/${input.name}.patch`, { mustExist: true, allowRoot: false });
      const definition = loadBenchDefinition(deps.benchRoot, input.targetId);
      const policy = await deps.autonomyPolicies.findActiveForTarget(ctx.orgId, input.targetId, deps.clock.now().toISOString());
      if (!policy?.level2Enabled) throw new ConflictError('Sign an Autonomy Policy with level 2 enabled for this target first');

      const manifest = target.manifest;
      const incident = await deps.incidents.open(ctx, {
        source: 'audit', targetId: input.targetId, accountableHumanId: ctx.actorId, severity: 'HIGH',
        title: `[Demo] Canary scenario '${input.name}' on ${input.targetId}`,
      });
      await deps.incidents.transition(ctx, incident.id, 'triaging', { reason: `Demo canary scenario '${input.name}'` });
      await deps.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'Replaying the known exploit from the bench definition' });
      const finding = await deps.incidents.attachFinding(ctx, incident.id, {
        findingKey: `demo-${input.name}`, title: `${definition.vulnClass} on ${definition.originalExploit.requests[0]?.path ?? 'target'}`,
        vulnClass: definition.vulnClass, severity: 'HIGH',
      });

      const jobName = `canary-scenario:${ctx.orgId}:${input.targetId}`;
      if (deps.queue.has(jobName)) throw new ConflictError(`A canary scenario for '${input.targetId}' is already running`);
      deps.queue.enqueue(jobName, async () => {
        try {
          const redactor = createSecretRedactor(deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : []);
          const targetRoot = resolveContainedPath(deps.fixturesRoot, input.targetId, { mustExist: true, allowRoot: false });
          const repoRoot = gitToplevel(targetRoot);
          const subPath = path.relative(repoRoot, realpathSync(targetRoot));
          const sessionShort = `demo${randomUUID().replace(/-/g, '').slice(0, 8)}`;
          const worktree = createFindingWorktree({ repoRoot, worktreesRoot: deps.worktreesRoot, sessionShort, findingId: finding.id, baseBranch: target.baseBranch });
          const appRoot = subPath ? path.join(worktree.worktreePath, subPath) : worktree.worktreePath;
          const modules = path.join(targetRoot, 'node_modules');
          if (existsSync(modules)) cpSync(modules, path.join(appRoot, 'node_modules'), { recursive: true, verbatimSymlinks: true });
          const envFile = path.join(targetRoot, manifest.runtime.envFile);
          const envFilePath = existsSync(envFile) ? envFile : undefined;
          const runtime: ScenarioRuntime = { startCommand: manifest.runtime.startCommand, healthUrl: manifest.runtime.healthUrl, envFilePath };

          // Oracle on the clean worktree, exactly as the exploit phase derives it.
          const scenario = await runScenario(sandbox, appRoot, { requests: definition.originalExploit.requests, impactCheck: definition.impactCheck, runtime }, { redactor });
          const oracle = freezeImpactOracle({ findingId: finding.id, spec: definition.impactCheck, clean: scenario.impactBefore, exploited: scenario.impactAfter, nowIso: deps.clock.now().toISOString() });
          await deps.incidents.patchDetail(ctx, incident.id, { oracle, winningExploit: { findingId: finding.id, round: 0, exploit: definition.originalExploit } });
          await deps.incidents.emitEvent(ctx, incident.id, 'EXPLOIT_CONFIRMED', { findingId: finding.id, scenario: input.name });
          await deps.incidents.transition(ctx, incident.id, 'contained_remediating', { reason: 'Exploit replayed in the sandbox', eventType: 'NODE_COMPLETED' });
          try {
            const rule = deriveSignatureRule({ exploit: definition.originalExploit, publicVariants: loadPublicVariants(definition.vulnClass), vulnClass: definition.vulnClass });
            await deps.containment.activate(ctx, { incidentId: incident.id, rule });
          } catch {
            await deps.incidents.emitEvent(ctx, incident.id, 'AUDIT_FAILED', { stage: 'contain', reason: 'Containment could not be proposed for this scenario' });
          }
          await deps.incidents.transitionFinding(ctx, incident.id, finding.id, 'engaging', { reason: `Applying the pre-written '${input.name}' patch` });

          const commitSha = await applyAndCommit(worktree.worktreePath, appRoot, subPath, patchFile, `fix: ${input.name} (demo canary scenario)`);
          const diffSha256 = await computeCommittedDiffSha256(worktree.worktreePath, target.baseBranch);
          const gateRun = await runTrustGate({
            finding: { incidentId: incident.id, findingId: finding.id, vulnClass: definition.vulnClass, originalExploit: definition.originalExploit },
            commitSha, diffSha256, oracle, manifest, sandbox, appRoot, envFilePath, redactor, clock: deps.clock,
            repo: await createGitTrustGateRepo({ worktreePath: worktree.worktreePath, appRoot, baseBranch: target.baseBranch, targetId: input.targetId }),
            classification: { advisoryPackage: null, declaredChangeKind: 'stateless', policy },
          });
          await deps.incidents.recordTrustReport(ctx, gateRun.report);
          if (gateRun.verdict !== 'verified') {
            await deps.incidents.transitionFinding(ctx, incident.id, finding.id, 'escalated', { reason: 'Trust Gate rejected the scenario patch' });
            await deps.incidents.transition(ctx, incident.id, 'escalated', { reason: 'Trust Gate rejected the scenario patch', eventType: 'INCIDENT_ESCALATED' });
            return;
          }
          await deps.incidents.transitionFinding(ctx, incident.id, finding.id, 'verified', { reason: 'Trust Gate G1-G7 passed', branchName: worktree.branchName, diffSha256 });
          await deps.rollouts.start(ctx, { incidentId: incident.id, findingId: finding.id });
        } catch (error) {
          const reason = error instanceof ValidationError || error instanceof ConflictError || error instanceof NotFoundError ? error.message : 'Canary scenario failed';
          await deps.incidents.emitEvent(ctx, incident.id, 'AUDIT_FAILED', { findingId: finding.id, stage: 'canary_scenario', reason: reason.slice(0, 300) }).catch(() => undefined);
        }
      });
      return { incidentId: incident.id, findingId: finding.id };
    },
  };
}
