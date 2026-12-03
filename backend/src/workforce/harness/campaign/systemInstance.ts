import type { Clock } from '../../../core/security';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotFoundError, ValidationError } from '../../../core/errors';
import {
  BLOCKED_ENV_KEY_PATTERN,
  type SidecarKind,
  type SidecarServiceSpec,
} from '../../../contracts/environmentPlan';
import type { VariantRequest } from '../../../contracts/incident';
import { createSecretRedactor, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor, SandboxServiceHandle, SystemNetworkHandle } from '../../../engine/sandbox/dockerSandbox';
import {
  resolveSidecarEnvAssignments,
  startSidecars,
  type RunningSidecarsHandle,
  type SidecarBootSpec,
  type StartSidecarsFn,
} from '../../../engine/sandbox/sidecars';
import type { SystemAliasPlan, UnresolvedHost } from '../../../engine/sandbox/systemNetwork';
import { parseDotEnvText } from '../../../platform/targets/targetEnvVault';
import {
  probeRunningService,
  resolveRuntimeTarget,
  type ProbeSandboxHttpResult,
  type ScenarioRuntime,
} from '../../roles/arbiter/arbiter';
import { copyWorktreeInto } from './sandboxLifecycle';

/**
 * Design §14.4 / §3.2: a running system = every member booted from its own image and private
 * worktree copy, with its own env file (`.env` + system overlay), on one harness-created
 * `--internal` network with the aliases the harness derived. A single target is a system of one
 * and goes through the same path (§14.2 D4).
 *
 * Lifetimes: the exploration instance is one per campaign (allowed to drift); the judge opens a
 * fresh one per candidate (§14.11 invariant 4). Teardown is idempotent.
 */

const DEFAULT_BOOT_TIMEOUT_MS = 60_000;

export interface SystemMemberRuntime {
  targetId: string;
  /** The member's worktree at the campaign's frozen commit; copied, never mounted directly. */
  appRoot: string;
  /** `envFilePath` must be the member's merged `.env` + overlay file. */
  runtime: ScenarioRuntime;
  /** Lockfile-cached target image; the executor's default image otherwise. */
  image?: string;
  /** The member's own executor (bound to its target image builder); `input.sandbox` otherwise. */
  sandbox?: SandboxExecutor;
  services?: readonly SidecarServiceSpec[];
  sidecarEnvKeys?: readonly string[];
  extraEnv?: Readonly<Record<string, string>>;
}

export interface OpenSystemInstanceInput {
  /** Injected port (CLAUDE.md: never call the system clock statically). */
  clock: Clock;
  /** Must offer `startService` and `createSystemNetwork` (an isolated Docker executor). */
  sandbox: SandboxExecutor;
  members: readonly SystemMemberRuntime[];
  aliases: SystemAliasPlan;
  /** Masks the union of every member's secrets (§14.11 invariant 3). */
  redactor?: SecretRedactor;
  /** Docker-mountable parent for private copies and probe scratch dirs. */
  scratchRoot?: string;
  bootTimeoutMs?: number;
  probe?: typeof probeRunningService;
  /**
   * Design §14.9: a system instance counts as one sandbox run against
   * `ANTFLOW_MAX_CONCURRENT_SANDBOXES`. The slot is held from boot until `close()` (or a failed
   * boot), whatever the member count; shared by exploration and judge instances process-wide.
   */
  slots?: SystemInstanceSlots;
  startSidecars?: StartSidecarsFn;
}

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function composeRedactor(
  base: SecretRedactor | undefined,
  extraSecrets: readonly string[],
): SecretRedactor | undefined {
  const filtered = extraSecrets.filter((s) => s.trim().length > 0);
  if (filtered.length === 0) return base;
  const extra = createSecretRedactor(filtered);
  if (!base) return extra;
  return {
    redact: (text: string) => base.redact(extra.redact(text)),
    redactObject: <T>(value: T) => base.redactObject(extra.redactObject(value)),
  };
}

function collectSidecarSpecs(members: readonly SystemMemberRuntime[]): SidecarBootSpec[] {
  const byKind = new Map<SidecarKind, SidecarBootSpec>();
  for (const member of members) {
    for (const svc of member.services ?? []) {
      const existing = byKind.get(svc.kind);
      if (!existing) {
        byKind.set(svc.kind, { ...svc, repoRoot: member.appRoot });
      } else if (svc.initSql && existing.initSql && svc.initSql !== existing.initSql) {
        throw new ValidationError(
          `Conflicting initSql for sidecar '${svc.kind}': '${existing.initSql}' vs '${svc.initSql}'`,
        );
      } else if (svc.initSql && !existing.initSql) {
        byKind.set(svc.kind, { ...svc, repoRoot: member.appRoot });
      }
    }
  }
  return [...byKind.values()];
}

function buildMemberEnvFile(
  member: SystemMemberRuntime,
  sidecars: RunningSidecarsHandle | undefined,
  envDir: string,
  tempEnvFiles: string[],
): string | undefined {
  const hasExtraEnv = member.extraEnv !== undefined && Object.keys(member.extraEnv).length > 0;
  const hasSidecarEnvKeys = member.sidecarEnvKeys !== undefined && member.sidecarEnvKeys.length > 0;
  if (!sidecars && !hasExtraEnv && !hasSidecarEnvKeys) {
    return member.runtime.envFilePath;
  }

  const merged: Record<string, string> = {};
  if (member.extraEnv) {
    for (const [key, value] of Object.entries(member.extraEnv)) {
      if (!ENV_KEY_PATTERN.test(key) || BLOCKED_ENV_KEY_PATTERN.test(key) || key === '__proto__') {
        throw new ValidationError(`Member '${member.targetId}' extraEnv key '${key}' is not allowed`);
      }
      if (/[\r\n\0]/.test(value)) {
        throw new ValidationError(
          `Member '${member.targetId}' extraEnv value for '${key}' contains invalid control characters`,
        );
      }
      merged[key] = value;
    }
  }

  if (member.runtime.envFilePath && existsSync(member.runtime.envFilePath)) {
    const parsed = parseDotEnvText(readFileSync(member.runtime.envFilePath, 'utf-8'));
    for (const { key, value } of parsed.entries) {
      merged[key] = value;
    }
  }

  // A member that declared no sidecar keeps its own DATABASE_URL: sidecars are shared by the
  // system, but only the members that asked for one are pointed at it.
  const usesSidecars = (member.services?.length ?? 0) > 0 || hasSidecarEnvKeys;
  const sidecarVars = sidecars && usesSidecars
    ? sidecars.envFor(member.sidecarEnvKeys)
    : resolveSidecarEnvAssignments({}, member.sidecarEnvKeys);
  for (const [key, value] of Object.entries(sidecarVars)) {
    merged[key] = value;
  }

  const keys = Object.keys(merged);
  if (keys.length === 0) {
    return member.runtime.envFilePath;
  }

  mkdirSync(envDir, { recursive: true });
  const tempEnvPath = path.join(envDir, `antflow-sysenv-${randomUUID()}.env`);
  const content = `${keys.map((k) => `${k}=${merged[k]}`).join('\n')}\n`;
  writeFileSync(tempEnvPath, content, { encoding: 'utf-8', mode: 0o600 });
  try {
    chmodSync(tempEnvPath, 0o600);
  } catch {
    // Best-effort on filesystems without POSIX chmod.
  }
  tempEnvFiles.push(tempEnvPath);
  return tempEnvPath;
}

/** A process-wide slot pool (an `AsyncSemaphore`). */
export interface SystemInstanceSlots {
  acquire(): Promise<() => void>;
}

/** What another member logged while a probe ran (§14.6 "request to edge → ledger received a debit"). */
export interface MemberObservation {
  service: string;
  /** Redacted, newest lines last, capped. */
  lines: string[];
}

const MAX_OBSERVATION_LINES = 20;
const MAX_OBSERVATION_LINE_CHARS = 300;

export interface SystemInstance {
  network: string;
  memberIds: string[];
  startedAt: string;
  /** Hosts in member env the harness could not map; surfaced on the blackboard / scope report. */
  unresolvedHosts: UnresolvedHost[];
  /**
   * Sends requests to one member (by targetId; the harness resolves its alias). A request may name
   * another member via `service`. State persists across probes.
   */
  probe(
    targetId: string,
    requests: readonly VariantRequest[],
    setup?: readonly VariantRequest[],
  ): Promise<ProbeSandboxHttpResult & { observations?: MemberObservation[] }>;
  close(): Promise<void>;
}

interface RunningMember {
  member: SystemMemberRuntime;
  workdir: string;
  service?: SandboxServiceHandle;
}

export async function openSystemInstance(input: OpenSystemInstanceInput): Promise<SystemInstance> {
  const startService = input.sandbox.startService?.bind(input.sandbox);
  const createNetwork = input.sandbox.createSystemNetwork?.bind(input.sandbox);
  if (!startService || !createNetwork) throw new ValidationError('This sandbox cannot run a system instance');
  if (input.members.length === 0) throw new ValidationError('A system instance needs at least one member');
  const ids = input.members.map((m) => m.targetId);
  if (new Set(ids).size !== ids.length) throw new ValidationError('Duplicate system member');

  const sidecarSpecs = collectSidecarSpecs(input.members);
  const probe = input.probe ?? probeRunningService;
  const scratch = input.scratchRoot ? { scratchRoot: input.scratchRoot } : {};
  let effectiveRedactor = input.redactor;
  const redact = (text: string) => (effectiveRedactor ? effectiveRedactor.redact(text) : text);
  if (input.scratchRoot) mkdirSync(input.scratchRoot, { recursive: true });

  const release = input.slots ? await input.slots.acquire() : () => undefined;
  let network: SystemNetworkHandle | undefined;
  let sidecars: RunningSidecarsHandle | undefined;
  const running: RunningMember[] = [];
  const tempEnvFiles: string[] = [];
  const teardown = async () => {
    try {
      for (const r of running) await r.service?.stop().catch(() => undefined);
      await sidecars?.stop().catch(() => undefined);
      await network?.remove().catch(() => undefined);
      for (const r of running) rmSync(r.workdir, { recursive: true, force: true });
      for (const envPath of tempEnvFiles) rmSync(envPath, { force: true });
    } finally {
      release();
    }
  };

  try {
    network = await createNetwork();
    if (sidecarSpecs.length > 0) {
      const startSidecarsFn = input.startSidecars ?? startSidecars;
      sidecars = await startSidecarsFn({
        internalNetwork: network.name,
        specs: sidecarSpecs,
        ...(input.redactor ? { redactor: input.redactor } : {}),
      });
      effectiveRedactor = composeRedactor(input.redactor, sidecars.secrets);
    }

    for (const member of input.members) {
      const target = resolveRuntimeTarget(member.runtime);
      const workdir = mkdtempSync(path.join(input.scratchRoot ?? os.tmpdir(), 'antflow-sysmember-'));
      const entry: RunningMember = { member, workdir };
      running.push(entry);
      copyWorktreeInto(member.appRoot, workdir);
      const envFilePath = buildMemberEnvFile(
        member,
        sidecars,
        input.scratchRoot ?? os.tmpdir(),
        tempEnvFiles,
      );
      const start = member.sandbox?.startService?.bind(member.sandbox) ?? startService;
      entry.service = await start({
        command: target.command,
        hostWorkdir: workdir,
        envFilePath,
        env: { PORT: String(target.port) },
        internalNetwork: network.name,
        aliases: input.aliases.aliasesByMember[member.targetId] ?? [member.targetId],
        ...(member.image ? { image: member.image } : {}),
      });
    }

    // Readiness: every member answers its own health path before anything is sent.
    for (const r of running) {
      const target = resolveRuntimeTarget(r.member.runtime);
      try {
        await probe(
          input.sandbox,
          {
            systemMember: { internalNetwork: network.name, host: r.member.targetId },
            requests: [{ method: 'GET', path: target.readyPath }],
            runtime: r.member.runtime,
            bootTimeoutMs: input.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT_MS,
            ...scratch,
          },
          effectiveRedactor ? { redactor: effectiveRedactor } : {},
        );
      } catch (error) {
        const tail = (await r.service?.logsTail?.()) ?? '';
        const reason = error instanceof Error ? error.message : String(error);
        throw new ValidationError(
          redact(`System member '${r.member.targetId}' did not become ready: ${reason}${tail ? `\n--- log tail ---\n${tail}` : ''}`),
        );
      }
    }
  } catch (error) {
    await teardown();
    throw error;
  }

  const networkName = network.name;
  const byId = new Map(running.map((r) => [r.member.targetId, r.member]));
  const memberPorts = Object.fromEntries(running.map((r) => [r.member.targetId, resolveRuntimeTarget(r.member.runtime).port]));
  let closed: Promise<void> | undefined;
  return {
    network: networkName,
    memberIds: [...ids],
    startedAt: input.clock.now().toISOString(),
    unresolvedHosts: [...input.aliases.unresolved],
    probe: async (targetId, requests, setup) => {
      const member = byId.get(targetId);
      if (!member) throw new NotFoundError(`'${targetId}' is not a member of this system`);
      const since = input.clock.now().toISOString();
      const result = await probe(
        input.sandbox,
        {
          systemMember: { internalNetwork: networkName, host: targetId, members: memberPorts },
          requests,
          ...(setup ? { setup } : {}),
          runtime: member.runtime,
          ...scratch,
        },
        effectiveRedactor ? { redactor: effectiveRedactor } : {},
      );
      if (running.length < 2) return result;
      // Observations: what every other member logged during this probe (the harness reads their
      // container output; agents never get a shell). Redacted with the union of member secrets.
      const observations: MemberObservation[] = [];
      for (const r of running) {
        if (r.member.targetId === targetId || !r.service?.logsSince) continue;
        const text = redact(await r.service.logsSince(since));
        const lines = text
          .split('\n')
          .map((line) => line.trimEnd().slice(0, MAX_OBSERVATION_LINE_CHARS))
          .filter((line) => line.length > 0)
          .slice(-MAX_OBSERVATION_LINES);
        if (lines.length > 0) observations.push({ service: r.member.targetId, lines });
      }
      return observations.length > 0 ? { ...result, observations } : result;
    },
    close: () => (closed ??= teardown()),
  };
}
