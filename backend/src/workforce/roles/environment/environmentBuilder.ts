import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import type { AuditRepository } from '../../../core/auditRepository';
import type { RequestContext } from '../../../core/context';
import { NotFoundError, ValidationError } from '../../../core/errors';
import type { AsyncSemaphore } from '../../../core/queue/asyncSemaphore';
import type { JobQueue } from '../../../core/queue/jobQueue';
import type { Clock, VaultCrypto } from '../../../core/security';
import {
  compileEnvironmentPlanToPipelineYaml,
  environmentPlanSchema,
  extractMissingEnvKeys,
  validateInstallCommand,
  type EnvironmentPlan,
  type EnvironmentProposalState,
} from '../../../contracts/environmentPlan';
import type { TargetManifest } from '../../../contracts/types';
import type { SecurityCodeGraph } from '../../../engine/code-graph';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { createSecretRedactor, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import { startSidecars, type StartSidecarsFn } from '../../../engine/sandbox/sidecars';
import type { TargetSandboxImageBuilder } from '../../../engine/sandbox/targetImageBuilder';
import { agentRefOf, type AgentModelResolver } from '../../../platform/agents/agentSettings.service';
import { manifestToPipelineYaml } from '../../../platform/targets/pipelineConfig';
import {
  decryptTargetDotEnv,
  extractRedactionSecretsFromEnv,
  parseDotEnvText,
  withMaterializedTargetEnvFile,
} from '../../../platform/targets/targetEnvVault';
import type { SecurityTargetRecord, SecurityTargetsRepository } from '../../../platform/targets/targets.repository';
import { actorOf } from '../../harness/agentPermissions';
import { runAgent } from '../../harness/agentRuntime';
import { composeRedactor, openSystemInstance } from '../../harness/campaign/systemInstance';
import { requireAgent } from '../../harness/definitions/agents';
import { singlePhaseFsm } from '../../harness/engagement/engagementAgent';
import { capUtf8Tail, createSecurityTools, type TryEnvironmentResult } from '../../harness/tools';
import { probeRunningService, stableStringify } from '../arbiter/arbiter';

export const ENVIRONMENT_BUILDER_AGENT = 'environment-builder';

const MAX_ENVIRONMENT_TRIES = 3;
const ENV_LOG_MAX_BYTES = 4096;
const MAX_EXAMPLE_ENV_DEPTH = 3;
const MAX_EXAMPLE_ENV_BYTES = 64 * 1024;
const SKIPPED_WALK_DIRS = new Set(['.git', 'node_modules', '.antflow-worktrees', 'worktrees']);

export interface EnvironmentBuilderDeps {
  targets: SecurityTargetsRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  jobQueue: JobQueue;
  resolveAgentModel: AgentModelResolver;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  sandbox?: SandboxExecutor;
  targetImageBuilder?: TargetSandboxImageBuilder;
  vaultCrypto?: VaultCrypto;
  targetsRoot: string;
  worktreesRoot: string;
  systemSlots?: AsyncSemaphore;
  startSidecars?: StartSidecarsFn;
  probeRunning?: typeof probeRunningService;
  onError?: (scope: string, summary: string) => void;
}

export interface EnvironmentBuilderService {
  enqueueAuto(ctx: RequestContext, targetId: string): Promise<EnvironmentProposalState | null>;
  triggerManual(ctx: RequestContext, targetId: string): Promise<{ queued: boolean; proposal: EnvironmentProposalState }>;
  getProposal(ctx: RequestContext, targetId: string): Promise<{
    targetId: string;
    proposal: EnvironmentProposalState | null;
    savedPipelineYaml: string;
    savedEnvKeys: string[];
  }>;
  runForTarget(ctx: RequestContext, targetId: string): Promise<EnvironmentProposalState>;
  idle(): Promise<void>;
}

function jobNameFor(orgId: string, targetId: string): string {
  return `env-builder:${orgId}:${targetId}`;
}

function makeRunningProposal(startedAt: string): EnvironmentProposalState {
  return {
    status: 'running',
    startedAt,
    finishedAt: null,
    triesUsed: 0,
    plan: null,
    proposedPipelineYaml: null,
    missingEnvKeys: [],
    lastStage: null,
    lastLog: null,
    appliedAt: null,
    verified: false,
  };
}

function emptyCodeGraph(targetId: string): SecurityCodeGraph {
  return {
    artifact: {
      targetId,
      auditScope: 'full_service',
      stats: { files: 0, symbols: 0, entrypoints: 0, sinks: 0, attackPaths: 0, sharedStateContentions: 0 },
      godNodes: [],
      attackPaths: [],
      sharedStateContention: [],
      surprisingConnections: [],
      diffBlastRadiusFiles: [],
    },
    nodes: [],
    edges: [],
    externalCalls: [],
  };
}

function sanitizeLog(redactor: SecretRedactor, raw: string): string {
  const first = redactor.redact(raw);
  const capped = capUtf8Tail(first, ENV_LOG_MAX_BYTES);
  const second = redactor.redact(capped);
  return Buffer.byteLength(second, 'utf8') > ENV_LOG_MAX_BYTES
    ? redactor.redact(capUtf8Tail(second, ENV_LOG_MAX_BYTES))
    : second;
}

function extractExecErrorLog(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { stderr?: unknown; stdout?: unknown; message?: unknown };
    const stderr = typeof e.stderr === 'string' || Buffer.isBuffer(e.stderr) ? String(e.stderr).trim() : '';
    const stdout = typeof e.stdout === 'string' || Buffer.isBuffer(e.stdout) ? String(e.stdout).trim() : '';
    const msg = typeof e.message === 'string' ? e.message.trim() : '';
    const parts: string[] = [];
    if (stderr) parts.push(stderr);
    if (stdout) parts.push(stdout);
    if (msg && (!stderr || !msg.includes(stderr))) {
      parts.unshift(msg);
    }
    if (parts.length > 0) {
      return parts.join('\n');
    }
  }
  return err instanceof Error ? err.message : String(err);
}

function stablePlanEquals(a: EnvironmentPlan, b: EnvironmentPlan): boolean {
  return stableStringify(a) === stableStringify(b);
}

function isExampleEnvFileName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower === '.env.example' || lower === '.env.sample' || lower === '.env.template') {
    return true;
  }
  return lower.startsWith('.env.') && lower.endsWith('.example') && lower.length > '.env..example'.length;
}

function isInsideDir(rootReal: string, candidateReal: string): boolean {
  const prefix = rootReal.endsWith(path.sep) ? rootReal : `${rootReal}${path.sep}`;
  return candidateReal.startsWith(prefix);
}

/** Discovers `.env.example`/`.env.sample`/`.env.template` key names safely; never reads or returns values. */
function discoverExampleEnvKeys(targetDirReal: string): Array<{ file: string; keys: string[] }> {
  const discovered: Array<{ file: string; keys: string[] }> = [];

  const walk = (dirReal: string, relPrefix: string, depth: number): void => {
    let entries;
    try {
      entries = readdirSync(dirReal, { withFileTypes: true, encoding: 'utf-8' }).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (SKIPPED_WALK_DIRS.has(entry.name)) continue;

      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const fullPath = path.join(dirReal, entry.name);

      let entryReal: string;
      try {
        entryReal = realpathSync(fullPath);
      } catch {
        continue;
      }
      if (!isInsideDir(targetDirReal, entryReal)) continue;

      if (entry.isDirectory()) {
        if (depth < MAX_EXAMPLE_ENV_DEPTH) {
          walk(entryReal, relPath, depth + 1);
        }
        continue;
      }

      if (!entry.isFile() || !isExampleEnvFileName(entry.name)) continue;

      try {
        const stat = statSync(entryReal);
        if (!stat.isFile() || stat.size > MAX_EXAMPLE_ENV_BYTES) continue;
        const text = readFileSync(entryReal, 'utf-8');
        const keys = new Set<string>();
        for (const rawLine of text.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.startsWith('#')) continue;
          const candidate = line.startsWith('export ') ? line.slice('export '.length).trim() : line;
          const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(candidate);
          if (match) keys.add(match[1]!);
        }
        discovered.push({ file: relPath, keys: [...keys].sort() });
      } catch {
        // Skip unreadable example files
      }
    }
  };

  walk(targetDirReal, '', 0);
  return discovered;
}

function resolvePlanHealthEndpoint(plan: EnvironmentPlan): {
  port: number;
  healthPath: string;
  healthUrl: string;
} {
  const port = plan.run.port;
  if (plan.run.healthcheck.startsWith('/')) {
    const healthPath = plan.run.healthcheck;
    return { port, healthPath, healthUrl: `http://127.0.0.1:${port}${healthPath}` };
  }
  const parsed = new URL(plan.run.healthcheck);
  const healthPath = `${parsed.pathname || '/'}${parsed.search}`;
  return { port, healthPath, healthUrl: `http://127.0.0.1:${port}${healthPath}` };
}

function collectFallbackDiskEnvSecrets(targetDirReal: string, envFileName: string): string[] {
  const candidate = path.join(targetDirReal, envFileName);
  try {
    const stat = lstatSync(candidate);
    if (stat.isSymbolicLink() || !stat.isFile()) return [];
    const real = realpathSync(candidate);
    if (!isInsideDir(targetDirReal, real)) return [];
    const parsed = parseDotEnvText(readFileSync(real, 'utf-8'));
    return extractRedactionSecretsFromEnv(parsed);
  } catch {
    return [];
  }
}

export function createEnvironmentBuilderService(deps: EnvironmentBuilderDeps): EnvironmentBuilderService {
  async function buildBaseRedactor(
    orgId: string,
    target?: SecurityTargetRecord,
    targetDirReal?: string,
  ): Promise<SecretRedactor> {
    const secrets: string[] = [];
    if (deps.collectOrgSecrets) {
      try {
        secrets.push(...(await deps.collectOrgSecrets(orgId)));
      } catch {
        // Best-effort org secret collection
      }
    }
    if (target && deps.vaultCrypto) {
      for (const readBlob of [
        () => deps.targets.getEncryptedEnv(orgId, target.targetId),
        () => deps.targets.getEncryptedSystemEnv(orgId, target.targetId),
      ]) {
        try {
          const encrypted = await readBlob();
          const parsed = decryptTargetDotEnv(deps.vaultCrypto, encrypted);
          if (parsed) {
            secrets.push(...extractRedactionSecretsFromEnv(parsed));
          }
        } catch {
          // Skip corrupt/mismatched vault blob rather than breaking redaction
        }
      }
    } else if (target && targetDirReal && existsSync(path.join(targetDirReal, target.manifest.runtime.envFile))) {
      secrets.push(...collectFallbackDiskEnvSecrets(targetDirReal, target.manifest.runtime.envFile));
    }
    return createSecretRedactor(secrets);
  }

  async function runForTarget(ctx: RequestContext, targetId: string): Promise<EnvironmentProposalState> {
    const target = await deps.targets.getByTargetId(ctx.orgId, targetId);
    if (!target) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    const startedAt =
      target.environmentProposal?.status === 'running'
        ? target.environmentProposal.startedAt
        : deps.clock.now().toISOString();

    let baseRedactor = await buildBaseRedactor(ctx.orgId, target);
    const dynamicSecrets = new Set<string>();
    const currentRedactor = (): SecretRedactor =>
      composeRedactor(baseRedactor, [...dynamicSecrets]) ?? baseRedactor;
    const liveRedactor: SecretRedactor = {
      redact: (text) => currentRedactor().redact(text),
      redactObject: <T>(value: T) => currentRedactor().redactObject(value),
    };

    const state: {
      triesUsed: number;
      lastResult: TryEnvironmentResult | null;
      verifiedPlan: EnvironmentPlan | null;
      /** Passed validation but needs install scripts nobody approved: it cannot be verified yet. */
      scriptGatedPlan: EnvironmentPlan | null;
      submittedPlan: EnvironmentPlan | null;
    } = {
      triesUsed: 0,
      lastResult: null,
      verifiedPlan: null,
      scriptGatedPlan: null,
      submittedPlan: null,
    };

    const recordResult = (raw: TryEnvironmentResult): TryEnvironmentResult => {
      const r = currentRedactor();
      const sanitized: TryEnvironmentResult = {
        stage: raw.stage,
        ok: raw.ok,
        log: sanitizeLog(r, raw.log),
        ...(raw.note !== undefined ? { note: r.redact(raw.note) } : {}),
      };
      state.lastResult = sanitized;
      return sanitized;
    };

    try {
      if (!deps.sandbox) {
        throw new ValidationError('Sandbox executor is not configured');
      }

      const agent = requireAgent(ENVIRONMENT_BUILDER_AGENT, 'standalone');
      const resolved = await deps.resolveAgentModel(ctx.orgId, agentRefOf(agent));
      const targetDir = resolveContainedPath(deps.targetsRoot, targetId, {
        mustExist: true,
        allowRoot: false,
      });

      baseRedactor = await buildBaseRedactor(ctx.orgId, target, targetDir);
      const exampleEnvFiles = discoverExampleEnvKeys(targetDir);

      const environmentTester = async (plan: EnvironmentPlan): Promise<TryEnvironmentResult> => {
        if (state.triesUsed >= MAX_ENVIRONMENT_TRIES) {
          return recordResult({
            stage: 'validate',
            ok: false,
            log: 'Maximum of 3 try_environment attempts reached for this run.',
          });
        }
        state.triesUsed += 1;

        const parsed = environmentPlanSchema.safeParse(plan);
        if (!parsed.success) {
          return recordResult({
            stage: 'validate',
            ok: false,
            log: parsed.error.issues.map((i) => `${i.path.join('.') || 'plan'}: ${i.message}`).join('; '),
          });
        }
        const parsedPlan = parsed.data;

        for (const service of parsedPlan.services) {
          if (service.initSql === undefined) continue;
          try {
            const resolvedSql = resolveContainedPath(targetDir, service.initSql, {
              mustExist: true,
              allowRoot: false,
            });
            const stat = statSync(resolvedSql);
            if (!stat.isFile() && !stat.isDirectory()) {
              return recordResult({
                stage: 'validate',
                ok: false,
                log: `initSql '${service.initSql}' must be a file or directory inside the repository`,
              });
            }
          } catch (err) {
            return recordResult({
              stage: 'validate',
              ok: false,
              log: extractExecErrorLog(err),
            });
          }
        }

        const sanitizedInstalls: string[] = [];
        for (const cmd of parsedPlan.install) {
          const check = validateInstallCommand(cmd);
          if (!check.ok) {
            return recordResult({
              stage: 'validate',
              ok: false,
              log: check.reason,
            });
          }
          sanitizedInstalls.push(check.sanitized);
        }

        const approvedAllowScripts = target.manifest.sandboxBuild?.allowScripts ?? [];
        const effectiveAllowScripts = parsedPlan.allowScripts.filter((pkg) =>
          approvedAllowScripts.includes(pkg),
        );
        const unapprovedAllowScripts = parsedPlan.allowScripts.filter(
          (pkg) => !approvedAllowScripts.includes(pkg),
        );
        if (unapprovedAllowScripts.length > 0) state.scriptGatedPlan = parsedPlan;

        const trialManifest: TargetManifest = {
          ...target.manifest,
          sandboxBuild: {
            ...target.manifest.sandboxBuild,
            baseImage: parsedPlan.baseImage,
            ...(sanitizedInstalls.length > 0
              ? { installCommands: sanitizedInstalls, installCommand: sanitizedInstalls[0] }
              : { installCommands: undefined, installCommand: undefined }),
            allowScripts: effectiveAllowScripts,
          },
        };

        let resolvedImage = parsedPlan.baseImage;
        if (deps.targetImageBuilder) {
          try {
            const prepared = await deps.targetImageBuilder.ensureTargetImage(targetDir, trialManifest);
            if (prepared.skippedReason === 'docker_unavailable') {
              return recordResult({
                stage: 'build',
                ok: false,
                log: 'Docker daemon is unavailable for sandbox build',
              });
            }
            resolvedImage = !prepared.skippedReason ? prepared.imageTag : parsedPlan.baseImage;
          } catch (err) {
            return recordResult({
              stage: 'build',
              ok: false,
              log: extractExecErrorLog(err),
            });
          }
        }

        const { healthPath, healthUrl } = resolvePlanHealthEndpoint(parsedPlan);
        const extraEnv: Record<string, string> = {};
        const sidecarEnvKeys: string[] = [];
        for (const entry of parsedPlan.env) {
          if (entry.from === 'sidecar') {
            sidecarEnvKeys.push(entry.name);
          } else if (entry.value !== undefined) {
            extraEnv[entry.name] = entry.value;
          }
        }

        const wrappedStartSidecars: StartSidecarsFn = async (scInput) => {
          const handle = await (deps.startSidecars ?? startSidecars)(scInput);
          for (const secret of handle.secrets) {
            if (secret) dynamicSecrets.add(secret);
          }
          return handle;
        };

        return withMaterializedTargetEnvFile(
          {
            orgId: ctx.orgId,
            targetId: target.targetId,
            targetRoot: targetDir,
            fallbackEnvFile: target.manifest.runtime.envFile,
            worktreesRoot: deps.worktreesRoot,
            targetsRepo: deps.targets,
            vaultCrypto: deps.vaultCrypto,
          },
          async (envFilePath) => {
            let instance: Awaited<ReturnType<typeof openSystemInstance>>;
            try {
              instance = await openSystemInstance({
                clock: deps.clock,
                sandbox: deps.sandbox!,
                members: [
                  {
                    targetId: target.targetId,
                    appRoot: targetDir,
                    runtime: {
                      startCommand: parsedPlan.run.command,
                      healthUrl,
                      envFilePath,
                    },
                    image: resolvedImage,
                    services: parsedPlan.services,
                    sidecarEnvKeys,
                    extraEnv,
                  },
                ],
                aliases: {
                  aliasesByMember: { [target.targetId]: [target.targetId] },
                  unresolved: [],
                },
                redactor: liveRedactor,
                scratchRoot: path.join(deps.worktreesRoot, '.env-builder'),
                slots: deps.systemSlots,
                startSidecars: wrappedStartSidecars,
                probe: deps.probeRunning,
              });
            } catch (err) {
              return recordResult({
                stage: 'boot',
                ok: false,
                log: extractExecErrorLog(err),
              });
            }

            try {
              let probeRes: Awaited<ReturnType<typeof instance.probe>>;
              try {
                probeRes = await instance.probe(target.targetId, [{ method: 'GET', path: healthPath }]);
              } catch (err) {
                return recordResult({
                  stage: 'health',
                  ok: false,
                  log: extractExecErrorLog(err),
                });
              }

              const first = probeRes.responses[0];
              const healthy =
                first !== undefined &&
                first.status !== null &&
                first.status >= 200 &&
                first.status < 400 &&
                probeRes.healthAliveAfter;

              if (!healthy) {
                return recordResult({
                  stage: 'health',
                  ok: false,
                  log: `GET ${healthPath} returned status ${String(first?.status ?? null)} (alive=${probeRes.healthAliveAfter}): ${first?.bodyPreview ?? first?.error ?? ''}`,
                });
              }

              state.verifiedPlan = parsedPlan;
              return recordResult({
                stage: 'health',
                ok: true,
                log: `GET ${healthPath} returned HTTP ${first.status}`,
                ...(unapprovedAllowScripts.length > 0
                  ? {
                      note: `Unapproved allowScripts [${unapprovedAllowScripts.join(', ')}] were skipped during trial and take effect only after a human saves.`,
                    }
                  : {}),
              });
            } finally {
              await instance.close();
            }
          },
        );
      };

      const finishTaskTool = tool({
        description:
          'Submit the verified environment plan after try_environment returned ok: true at stage "health" for this exact plan.',
        inputSchema: z.object({
          plan: environmentPlanSchema,
          summary: z.string().trim().max(1000).optional(),
        }),
        execute: async (input) => {
          const verified = state.verifiedPlan !== null && stablePlanEquals(input.plan, state.verifiedPlan);
          // A plan that fails only because its install scripts are not approved yet goes to the
          // human unverified: saving approves the scripts, a re-run verifies the plan with them.
          const scriptGated = state.scriptGatedPlan !== null && stablePlanEquals(input.plan, state.scriptGatedPlan);
          if (!verified && !scriptGated) {
            return {
              isError: true,
              accepted: false,
              error:
                'You must call try_environment and pass stage "health" (ok: true) for this exact plan before calling finish_task, unless the plan lists allowScripts that are not approved yet.',
            };
          }
          state.submittedPlan = input.plan;
          return {
            accepted: true,
            verified,
            summary: input.summary ?? (verified ? 'Verified environment plan ready for review.' : 'Plan needs install scripts approved before it can be verified.'),
          };
        },
      });

      const securityTools: ToolSet = createSecurityTools({
        orgId: ctx.orgId,
        agent: actorOf(agent),
        sessionId: `env-builder-${target.targetId}-${randomUUID().slice(0, 8)}`,
        workspaceRoot: targetDir,
        codeGraph: emptyCodeGraph(target.targetId),
        auditRepository: deps.auditRepository,
        clock: deps.clock,
        sandboxExecutor: deps.sandbox,
        secretRedactor: liveRedactor,
        findingWorktrees: new Map(),
        environmentTester,
      });

      const tools: ToolSet = {};
      for (const toolName of agent.frontmatter.tools) {
        if (toolName === 'finish_task') {
          tools.finish_task = finishTaskTool;
          continue;
        }
        const impl = securityTools[toolName];
        if (!impl) {
          throw new ValidationError(`Agent '${ENVIRONMENT_BUILDER_AGENT}' requests unknown tool '${toolName}'`);
        }
        tools[toolName] = impl;
      }

      const task = [
        `Prepare a verified sandbox environment plan for target '${target.targetId}'.`,
        UNTRUSTED_DATA_INSTRUCTION,
        encodeUntrustedData('target_metadata', {
          targetId: target.targetId,
          displayName: target.displayName,
          language: target.manifest.runtime.language,
          baseBranch: target.baseBranch,
        }),
        encodeUntrustedData('starter_pipeline', {
          pipelineYaml: target.pipelineYaml ?? manifestToPipelineYaml(target.manifest),
        }),
        encodeUntrustedData('env_keys', {
          existingVaultedEnvKeys: target.envKeys,
          exampleEnvFiles,
        }),
      ].join('\n');

      await runAgent({
        model: resolved.model,
        callSettings: resolved.callSettings,
        agent,
        task,
        tools,
        fsm: singlePhaseFsm(Object.keys(tools), ['finish_task']),
        redactor: liveRedactor,
        extractOutput: ({ toolResults }) => toolResults,
      });

      const finishedAt = deps.clock.now().toISOString();
      const submittedVerified =
        state.submittedPlan !== null && state.verifiedPlan !== null && stablePlanEquals(state.submittedPlan, state.verifiedPlan);
      const submittedScriptGated =
        state.submittedPlan !== null && state.scriptGatedPlan !== null && stablePlanEquals(state.submittedPlan, state.scriptGatedPlan);
      if (state.submittedPlan && (submittedVerified || submittedScriptGated)) {
        const proposedPipelineYaml = compileEnvironmentPlanToPipelineYaml(state.submittedPlan, {
          serviceName: target.displayName,
          language: target.manifest.runtime.language,
          testCommand: target.manifest.runtime.testCommand,
          buildCommand: target.manifest.sandboxBuild?.buildCommand,
          gatewayUpstreamUrl: target.manifest.production?.upstreamUrl,
          skills: target.manifest.defaultSkillPacks,
        });
        const missingEnvKeys = extractMissingEnvKeys(state.submittedPlan, target.envKeys);
        const readyProposal: EnvironmentProposalState = {
          status: 'ready',
          startedAt,
          finishedAt,
          triesUsed: Math.min(MAX_ENVIRONMENT_TRIES, state.triesUsed),
          plan: state.submittedPlan,
          proposedPipelineYaml,
          missingEnvKeys,
          lastStage: submittedVerified ? 'health' : (state.lastResult?.stage ?? null),
          lastLog: state.lastResult ? sanitizeLog(currentRedactor(), state.lastResult.log) : null,
          appliedAt: null,
          verified: submittedVerified,
        };
        await deps.targets.updateEnvironmentProposal(ctx.orgId, targetId, readyProposal, finishedAt);
        return readyProposal;
      }

      const failedProposal: EnvironmentProposalState = {
        status: 'failed',
        startedAt,
        finishedAt,
        triesUsed: Math.min(MAX_ENVIRONMENT_TRIES, state.triesUsed),
        plan: null,
        proposedPipelineYaml: null,
        missingEnvKeys: [],
        lastStage: state.lastResult?.stage ?? 'validate',
        lastLog: sanitizeLog(
          currentRedactor(),
          state.lastResult?.log ?? 'Environment builder finished without a verified healthcheck plan.',
        ),
        appliedAt: null,
        verified: false,
      };
      await deps.targets.updateEnvironmentProposal(ctx.orgId, targetId, failedProposal, finishedAt);
      return failedProposal;
    } catch (err) {
      const finishedAt = deps.clock.now().toISOString();
      const summary = extractExecErrorLog(err);
      const rawLog = state.lastResult?.log ? `${state.lastResult.log}\n${summary}` : summary;
      const redactedLog = sanitizeLog(currentRedactor(), rawLog);
      deps.onError?.('environmentBuilder', redactedLog);
      const failedProposal: EnvironmentProposalState = {
        status: 'failed',
        startedAt,
        finishedAt,
        triesUsed: Math.min(MAX_ENVIRONMENT_TRIES, state.triesUsed),
        plan: null,
        proposedPipelineYaml: null,
        missingEnvKeys: [],
        lastStage: state.lastResult?.stage ?? 'validate',
        lastLog: redactedLog,
        appliedAt: null,
        verified: false,
      };
      await deps.targets.updateEnvironmentProposal(ctx.orgId, targetId, failedProposal, finishedAt).catch(() => undefined);
      return failedProposal;
    }
  }

  return {
    async enqueueAuto(ctx, targetId) {
      if (!deps.sandbox) {
        return null;
      }
      const jobName = jobNameFor(ctx.orgId, targetId);
      if (deps.jobQueue.has(jobName)) {
        const existing = await deps.targets.getByTargetId(ctx.orgId, targetId);
        if (existing?.environmentProposal?.status === 'running') {
          return existing.environmentProposal;
        }
      }
      const nowIso = deps.clock.now().toISOString();
      const proposal = makeRunningProposal(nowIso);
      await deps.targets.updateEnvironmentProposal(ctx.orgId, targetId, proposal, nowIso);
      deps.jobQueue.enqueue(jobName, async () => {
        await runForTarget(ctx, targetId);
      });
      return proposal;
    },

    async triggerManual(ctx, targetId) {
      const target = await deps.targets.getByTargetId(ctx.orgId, targetId);
      if (!target) {
        throw new NotFoundError(`Target '${targetId}' not found`);
      }
      if (!deps.sandbox) {
        throw new ValidationError('Sandbox executor is not configured');
      }
      const jobName = jobNameFor(ctx.orgId, targetId);
      if (deps.jobQueue.has(jobName) && target.environmentProposal?.status === 'running') {
        return { queued: false, proposal: target.environmentProposal };
      }
      const nowIso = deps.clock.now().toISOString();
      const proposal = makeRunningProposal(nowIso);
      await deps.targets.updateEnvironmentProposal(ctx.orgId, targetId, proposal, nowIso);
      const queued = deps.jobQueue.enqueue(jobName, async () => {
        await runForTarget(ctx, targetId);
      });
      return { queued, proposal };
    },

    async getProposal(ctx, targetId) {
      const target = await deps.targets.getByTargetId(ctx.orgId, targetId);
      if (!target) {
        throw new NotFoundError(`Target '${targetId}' not found`);
      }
      const redactor = await buildBaseRedactor(ctx.orgId, target);
      return {
        targetId,
        proposal: redactor.redactObject(target.environmentProposal),
        savedPipelineYaml: target.pipelineYaml ?? manifestToPipelineYaml(target.manifest),
        savedEnvKeys: [...target.envKeys],
      };
    },

    runForTarget,

    async idle() {
      await deps.jobQueue.idle();
    },
  };
}
