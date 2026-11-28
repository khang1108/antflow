import type { RequestContext } from '../core/context';
import { ConflictError } from '../core/errors';
import type { Clock } from '../core/security/ports';
import type { TargetManifest } from '../engine/contracts/types';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import type { SecurityTargetRecord } from '../targets/targets.repository';
import type { SecurityAdvisoryRecord } from './advisories.repository';
import type { IntelService } from './intel.service';
import { readLockfile } from './lockfile';
import { parseOsvAdvisory } from './osv';
import type { LockedPackage, OsvClient } from './osvClient';

export const WATCHDOG_INTERVAL_MS = 15 * 60_000;

export interface WatchdogBudget {
  /** Locked (name, version) pairs sent to OSV per tick, across all targets. */
  maxPackages: number;
  /** Full advisory records fetched per tick. */
  maxAdvisories: number;
  /** Incidents the watchdog may open per tick. */
  maxNewIncidents: number;
}

export const DEFAULT_WATCHDOG_BUDGET: WatchdogBudget = { maxPackages: 5000, maxAdvisories: 50, maxNewIncidents: 10 };

export interface WatchdogDeps {
  targets: {
    listAll(): Promise<SecurityTargetRecord[]>;
    listByOrg?(orgId: string): Promise<SecurityTargetRecord[]>;
  };
  advisories: { listByOrg(orgId: string): Promise<SecurityAdvisoryRecord[]> };
  /** Only `targetId` + `advisoryId` are read: an incident is "already there" for every identity it covers. */
  incidents: { list(ctx: RequestContext): Promise<Array<{ targetId: string; advisoryId: string | null }>> };
  intel: Pick<IntelService, 'importAdvisory'>;
  osv: Pick<OsvClient, 'queryBatch' | 'getVuln'>;
  clock: Clock;
  fixturesRoot: string;
  budget?: WatchdogBudget;
  /** Short, secret-free operational lines (budget truncation, per-target failures). */
  log?: (line: string) => void;
}

export interface WatchdogTickResult {
  packagesQueried: number;
  advisoriesFetched: number;
  incidentsOpened: number;
  skippedKnown: number;
  truncated: boolean;
}

/** Locked versions the target declares; ecosystems without a reader are skipped (never guessed). */
export function lockedPackagesOf(manifest: TargetManifest, targetRoot: string): LockedPackage[] {
  const out = new Map<string, LockedPackage>();
  for (const entry of manifest.dependencyManifests) {
    const parsed = readLockfile(targetRoot, entry.lockfilePath);
    if (parsed.ecosystem !== entry.ecosystem) continue;
    for (const [name, versions] of parsed.versions) {
      for (const version of versions) {
        out.set(`${parsed.ecosystem}\u0000${name}\u0000${version}`, { ecosystem: parsed.ecosystem, name, version });
      }
    }
  }
  return [...out.values()];
}

function systemCtx(orgId: string, nowIso: string): RequestContext {
  return { orgId, actorId: 'system:osv-watchdog', correlationId: `osv_watchdog_${nowIso}` };
}

/**
 * Identities already handled on one target: every incident's advisory id plus that advisory's
 * aliases, so a GHSA and its CVE (or a later re-publish under another id) never open twice.
 */
function knownIdentities(
  targetId: string,
  incidents: ReadonlyArray<{ targetId: string; advisoryId: string | null }>,
  advisories: readonly SecurityAdvisoryRecord[],
): Set<string> {
  const aliasesById = new Map(advisories.map((a) => [a.advisoryId, a.aliases]));
  const known = new Set<string>();
  for (const incident of incidents) {
    if (incident.targetId !== targetId || !incident.advisoryId) continue;
    known.add(incident.advisoryId);
    for (const alias of aliasesById.get(incident.advisoryId) ?? []) known.add(alias);
  }
  return known;
}

/**
 * Flow A, automatic: every tick, ask OSV about each target's exact locked versions and route new
 * advisories through the same `importAdvisory` path as a manual import (which re-checks the
 * version against the affected ranges deterministically). At most one incident per
 * (target, advisory incl. aliases), ever.
 */
export function createOsvWatchdog(deps: WatchdogDeps) {
  const budget = deps.budget ?? DEFAULT_WATCHDOG_BUDGET;
  const log = deps.log ?? (() => undefined);

  async function runTick(scopedOrgId?: string): Promise<WatchdogTickResult> {
    const nowIso = deps.clock.now().toISOString();
    const result: WatchdogTickResult = { packagesQueried: 0, advisoriesFetched: 0, incidentsOpened: 0, skippedKnown: 0, truncated: false };

    const targetList = scopedOrgId
      ? (deps.targets.listByOrg
          ? await deps.targets.listByOrg(scopedOrgId)
          : (await deps.targets.listAll()).filter((t) => t.orgId === scopedOrgId)
        ).filter((t) => t.orgId === scopedOrgId)
      : await deps.targets.listAll();

    // 1. Exact locked versions per target, within the package budget.
    const queries: LockedPackage[] = [];
    const owners: SecurityTargetRecord[][] = [];
    const indexByKey = new Map<string, number>();
    for (const target of targetList) {
      let packages: LockedPackage[];
      try {
        const root = resolveContainedPath(deps.fixturesRoot, target.targetId, { mustExist: true, allowRoot: false });
        packages = lockedPackagesOf(target.manifest, root);
      } catch {
        log(`osv-watchdog: cannot read lockfiles of ${target.targetId}`);
        continue;
      }
      for (const pkg of packages) {
        const key = `${pkg.ecosystem}\u0000${pkg.name}\u0000${pkg.version}`;
        let index = indexByKey.get(key);
        if (index === undefined) {
          if (queries.length >= budget.maxPackages) {
            result.truncated = true;
            continue;
          }
          index = queries.push(pkg) - 1;
          indexByKey.set(key, index);
          owners.push([]);
        }
        if (!owners[index]!.includes(target)) owners[index]!.push(target);
      }
    }
    if (result.truncated) log(`osv-watchdog: package budget ${budget.maxPackages} reached, the rest waits for the next tick`);
    result.packagesQueried = queries.length;
    if (queries.length === 0) return result;

    // 2. Which vulnerabilities hit which targets.
    const hits = await deps.osv.queryBatch(queries);
    const perOrg = new Map<
      string,
      { incidents: Array<{ targetId: string; advisoryId: string | null }>; advisories: SecurityAdvisoryRecord[]; incidentsOpened: number }
    >();
    const orgState = async (orgId: string) => {
      let state = perOrg.get(orgId);
      if (!state) {
        const ctx = systemCtx(orgId, nowIso);
        state = { incidents: await deps.incidents.list(ctx), advisories: await deps.advisories.listByOrg(orgId), incidentsOpened: 0 };
        perOrg.set(orgId, state);
      }
      return state;
    };

    for (const hit of hits) {
      const targets = [...new Set(hit.packageIndexes.flatMap((i) => owners[i] ?? []))].filter(
        (t) => !scopedOrgId || t.orgId === scopedOrgId,
      );
      // Skip the fetch entirely when every hit target already has this id (or an alias of it)
      // or that target's organization already hit its per-tick new-incident cap.
      const pending: SecurityTargetRecord[] = [];
      for (const target of targets) {
        const state = await orgState(target.orgId);
        if (state.incidentsOpened >= budget.maxNewIncidents) continue;
        if (knownIdentities(target.targetId, state.incidents, state.advisories).has(hit.vulnId)) result.skippedKnown += 1;
        else pending.push(target);
      }
      if (pending.length === 0) continue;
      if (result.advisoriesFetched >= budget.maxAdvisories) {
        result.truncated = true;
        log(`osv-watchdog: advisory budget ${budget.maxAdvisories} reached`);
        break;
      }

      let raw: unknown;
      let identities: string[];
      try {
        raw = await deps.osv.getVuln(hit.vulnId);
        result.advisoriesFetched += 1;
        const core = parseOsvAdvisory(raw);
        identities = [core.advisoryId, ...core.aliases];
      } catch {
        log(`osv-watchdog: skipped ${hit.vulnId} (unreadable or unsupported record)`);
        continue;
      }

      for (const target of pending) {
        const state = await orgState(target.orgId);
        if (state.incidentsOpened >= budget.maxNewIncidents) {
          result.truncated = true;
          continue;
        }
        const known = knownIdentities(target.targetId, state.incidents, state.advisories);
        if (identities.some((id) => known.has(id))) {
          result.skippedKnown += 1;
          continue;
        }
        try {
          const imported = await deps.intel.importAdvisory(systemCtx(target.orgId, nowIso), raw, { targetIds: [target.targetId] });
          for (const outcome of imported.results) {
            if (outcome.outcome === 'incident_opened') {
              result.incidentsOpened += 1;
              state.incidentsOpened += 1;
              state.incidents.push({ targetId: outcome.targetId, advisoryId: imported.advisory.advisoryId });
            }
          }
          if (!state.advisories.some((a) => a.advisoryId === imported.advisory.advisoryId)) {
            state.advisories.push({ ...imported.advisory, rawPayloadJson: '' });
          }
        } catch {
          log(`osv-watchdog: import of ${hit.vulnId} for ${target.targetId} failed`);
        }
      }
    }
    return result;
  }

  return {
    tick(orgId?: string): Promise<WatchdogTickResult> {
      return runTick(orgId);
    },
    tickForOrg(orgId: string): Promise<WatchdogTickResult> {
      return runTick(orgId);
    },
  };
}

export interface WatchdogStatusSnapshot {
  intervalMs: number;
  inFlight: boolean;
  lastTick: (WatchdogTickResult & { completedAt: string }) | null;
}

/** Ticker: off unless ANTFLOW_WATCHDOG=1. One tick at a time, never overlapping. */
export function createOsvWatchdogJob(deps: WatchdogDeps, intervalMs = WATCHDOG_INTERVAL_MS) {
  const watchdog = createOsvWatchdog(deps);
  let timer: ReturnType<typeof setInterval> | undefined;
  let runningGlobal: Promise<WatchdogTickResult> | undefined;
  const runningByOrg = new Map<string, Promise<WatchdogTickResult>>();
  let lastTick: (WatchdogTickResult & { completedAt: string }) | null = null;
  const lastTickByOrg = new Map<string, WatchdogTickResult & { completedAt: string }>();

  async function tickForOrg(orgId: string): Promise<WatchdogTickResult> {
    if (runningGlobal || runningByOrg.has(orgId)) {
      throw new ConflictError('OSV watchdog poll is already in progress');
    }
    const p = watchdog.tickForOrg(orgId);
    runningByOrg.set(orgId, p);
    try {
      const result = await p;
      lastTickByOrg.set(orgId, { ...result, completedAt: deps.clock.now().toISOString() });
      deps.log?.(
        `osv-watchdog (${orgId}): ${result.packagesQueried} package(s), ${result.advisoriesFetched} advisory(ies), ` +
          `${result.incidentsOpened} incident(s) opened, ${result.skippedKnown} known`,
      );
      return result;
    } finally {
      runningByOrg.delete(orgId);
    }
  }

  async function tick(orgId?: string): Promise<WatchdogTickResult | undefined> {
    if (orgId) {
      if (runningGlobal || runningByOrg.has(orgId)) return undefined;
      try {
        return await tickForOrg(orgId);
      } catch {
        deps.log?.(`osv-watchdog (${orgId}): tick failed (OSV unreachable or refused)`);
        return undefined;
      }
    }
    if (runningGlobal || runningByOrg.size > 0) return undefined;
    runningGlobal = watchdog.tick();
    try {
      const result = await runningGlobal;
      lastTick = { ...result, completedAt: deps.clock.now().toISOString() };
      deps.log?.(
        `osv-watchdog: ${result.packagesQueried} package(s), ${result.advisoriesFetched} advisory(ies), ` +
          `${result.incidentsOpened} incident(s) opened, ${result.skippedKnown} known`,
      );
      return result;
    } catch {
      deps.log?.('osv-watchdog: tick failed (OSV unreachable or refused); retried next interval');
      return undefined;
    } finally {
      runningGlobal = undefined;
    }
  }

  return {
    tick,
    tickForOrg,
    status(orgId?: string): WatchdogStatusSnapshot {
      return {
        intervalMs,
        inFlight: orgId
          ? runningGlobal !== undefined || runningByOrg.has(orgId)
          : runningGlobal !== undefined || runningByOrg.size > 0,
        lastTick: orgId ? (lastTickByOrg.get(orgId) ?? null) : lastTick,
      };
    },
    start() {
      if (timer) return;
      void tick();
      timer = setInterval(() => void tick(), intervalMs);
      timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await Promise.allSettled([
        ...(runningGlobal ? [runningGlobal] : []),
        ...[...runningByOrg.values()],
      ]);
    },
  };
}

