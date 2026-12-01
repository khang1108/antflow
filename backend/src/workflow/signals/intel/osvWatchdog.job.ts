import type { RequestContext } from '../../../core/context';
import { ConflictError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import type { TargetManifest } from '../../../contracts/types';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import type { SecurityAdvisoriesRepository, SecurityAdvisoryRecord } from './advisories.repository';
import {
  assessContextualAdvisoryImpact,
  type ContextualImpactAssessment,
  type ContextualTargetContext,
} from './contextualRisk';
import { assessExposure, type ExposureAssessment } from './exposure';
import type { ImportAdvisoryOptions, IntelService } from './intel.service';
import { readLockfile } from './lockfile';
import { parseOsvAdvisory, type OsvAdvisoryCore } from './osv';
import type { LockedPackage, OsvClient } from './osvClient';
import type {
  WatchdogPollTrigger,
  WatchdogRepository,
} from './watchdogConfig.repository';

export const WATCHDOG_INTERVAL_MS = 15 * 60_000;

export interface WatchdogBudget {
  /** Locked (name, version) pairs sent to OSV per tick, across all targets. */
  maxPackages: number;
  /** Full advisory records fetched per tick. */
  maxAdvisories: number;
  /** Incidents the watchdog may open per tick. */
  maxNewIncidents: number;
}

export const DEFAULT_WATCHDOG_BUDGET: WatchdogBudget = {
  maxPackages: 5000,
  maxAdvisories: 50,
  maxNewIncidents: 10,
};

export interface WatchdogDeps {
  targets: {
    listAll(): Promise<SecurityTargetRecord[]>;
    listByOrg?(orgId: string): Promise<SecurityTargetRecord[]>;
  };
  advisories: {
    listByOrg(orgId: string): Promise<SecurityAdvisoryRecord[]>;
    upsertReceived?: SecurityAdvisoriesRepository['upsertReceived'];
    updateStatus?: SecurityAdvisoriesRepository['updateStatus'];
  };
  /** Only `targetId` + `advisoryId` (+ optional `id`) are read: an incident is "already there" for every identity it covers. */
  incidents: {
    list(ctx: RequestContext): Promise<Array<{ id?: string; targetId: string; advisoryId: string | null }>>;
  };
  /**
   * Design §6: a target/advisory pair the advisory chain already answered (any VEX statement) is
   * known, exactly like one with an incident, so a tick never re-runs the chain for it.
   */
  vex?: { list(orgId: string): Promise<Array<{ targetId: string; advisoryId: string }>> };
  intel: {
    importAdvisory(
      ctx: RequestContext,
      rawAdvisory: unknown,
      options?: ImportAdvisoryOptions,
    ): ReturnType<IntelService['importAdvisory']>;
  };
  osv: Pick<OsvClient, 'queryBatch' | 'getVuln'>;
  clock: Clock;
  targetsRoot: string;
  budget?: WatchdogBudget;
  /** Short, secret-free operational lines (budget truncation, per-target failures). */
  log?: (line: string) => void;
  watchdogRepo?: Pick<
    WatchdogRepository,
    | 'recordPollRun'
    | 'getLatestPollRunSync'
    | 'upsertAdvisoryAssessment'
    | 'listQueuedAssessments'
  >;
  resolveTargetContext?: (
    orgId: string,
    target: SecurityTargetRecord,
    targetRoot: string,
  ) => Promise<ContextualTargetContext>;
}

export interface WatchdogTickResult {
  packagesQueried: number;
  advisoriesFetched: number;
  incidentsOpened: number;
  skippedKnown: number;
  truncated: boolean;
  queuedCount?: number;
  filteredCount?: number;
}

export interface WatchdogTickOptions {
  trigger?: WatchdogPollTrigger;
  targetIds?: string[];
}

/** Locked versions the target declares; ecosystems without a reader are skipped (never guessed). */
export function lockedPackagesOf(manifest: TargetManifest, targetRoot: string): LockedPackage[] {
  const out = new Map<string, LockedPackage>();
  for (const entry of manifest.dependencyManifests) {
    const parsed = readLockfile(targetRoot, entry.lockfilePath);
    if (parsed.ecosystem !== entry.ecosystem) continue;
    for (const [name, versions] of parsed.versions) {
      for (const version of versions) {
        out.set(`${parsed.ecosystem}\u0000${name}\u0000${version}`, {
          ecosystem: parsed.ecosystem,
          name,
          version,
        });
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

interface CandidateExposure {
  raw: unknown;
  core: OsvAdvisoryCore;
  target: SecurityTargetRecord;
  targetRoot: string;
  exposure: Extract<ExposureAssessment, { affected: true }>;
}

interface AssessedCandidate extends CandidateExposure {
  contextual: ContextualImpactAssessment;
}

/**
 * Flow A, automatic: every tick, ask OSV about each target's exact locked versions, evaluate
 * contextual risk across all matches + previously queued items, filter dev-only/uncalled noise,
 * rank actionable advisories by `systemImpactScore DESC`, open up to `budget.maxNewIncidents`,
 * and persist overflow as `queued_by_impact` to drain automatically on subsequent ticks.
 */
export function createOsvWatchdog(deps: WatchdogDeps) {
  const budget = deps.budget ?? DEFAULT_WATCHDOG_BUDGET;
  const log = deps.log ?? (() => undefined);

  async function runTick(
    scopedOrgId?: string,
    tickOptions?: WatchdogTickOptions,
  ): Promise<WatchdogTickResult> {
    const nowIso = deps.clock.now().toISOString();
    const result: WatchdogTickResult = {
      packagesQueried: 0,
      advisoriesFetched: 0,
      incidentsOpened: 0,
      skippedKnown: 0,
      truncated: false,
    };

    const rawTargets = scopedOrgId
      ? (deps.targets.listByOrg
          ? await deps.targets.listByOrg(scopedOrgId)
          : (await deps.targets.listAll()).filter((t) => t.orgId === scopedOrgId)
        ).filter((t) => t.orgId === scopedOrgId)
      : await deps.targets.listAll();
    const targetList =
      tickOptions?.targetIds && tickOptions.targetIds.length > 0
        ? rawTargets.filter((t) => tickOptions.targetIds!.includes(t.targetId))
        : rawTargets;

    // 1. Exact locked versions per target, within the package budget.
    const queries: LockedPackage[] = [];
    const owners: SecurityTargetRecord[][] = [];
    const indexByKey = new Map<string, number>();
    const targetRootByKey = new Map<string, string>();
    const targetByKey = new Map<string, SecurityTargetRecord>();
    const packagesByOrg = new Map<string, Set<string>>();

    for (const target of targetList) {
      const targetKey = `${target.orgId}\u0000${target.targetId}`;
      targetByKey.set(targetKey, target);
      let packages: LockedPackage[];
      try {
        const root = resolveContainedPath(deps.targetsRoot, target.targetId, {
          mustExist: true,
          allowRoot: false,
        });
        targetRootByKey.set(targetKey, root);
        packages = lockedPackagesOf(target.manifest, root);
      } catch {
        log(`osv-watchdog: cannot read lockfiles of ${target.targetId}`);
        continue;
      }
      let orgPkgSet = packagesByOrg.get(target.orgId);
      if (!orgPkgSet) {
        orgPkgSet = new Set<string>();
        packagesByOrg.set(target.orgId, orgPkgSet);
      }
      for (const pkg of packages) {
        const key = `${pkg.ecosystem}\u0000${pkg.name}\u0000${pkg.version}`;
        orgPkgSet.add(key);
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
    if (result.truncated) {
      log(
        `osv-watchdog: package budget ${budget.maxPackages} reached, the rest waits for the next tick`,
      );
    }
    result.packagesQueried = queries.length;

    const perOrg = new Map<
      string,
      {
        incidents: Array<{ id?: string; targetId: string; advisoryId: string | null }>;
        /** Target/advisory pairs with a VEX statement. */
        answered: Array<{ targetId: string; advisoryId: string }>;
        advisories: SecurityAdvisoryRecord[];
        incidentsOpened: number;
        queuedCount: number;
        filteredCount: number;
        actionableFound: number;
        advisoriesFetched: number;
        skippedKnown: number;
        truncated: boolean;
        candidates: CandidateExposure[];
        notAffectedMatches: Array<{ raw: unknown; core: OsvAdvisoryCore; target: SecurityTargetRecord }>;
        seenCandidateKeys: Set<string>;
        touchedAdvisories: Map<string, { openedOrQueued: boolean }>;
      }
    >();
    const orgState = async (orgId: string) => {
      let state = perOrg.get(orgId);
      if (!state) {
        const ctx = systemCtx(orgId, nowIso);
        state = {
          incidents: await deps.incidents.list(ctx),
          answered: deps.vex ? (await deps.vex.list(orgId)).map(({ targetId, advisoryId }) => ({ targetId, advisoryId })) : [],
          advisories: await deps.advisories.listByOrg(orgId),
          incidentsOpened: 0,
          queuedCount: 0,
          filteredCount: 0,
          actionableFound: 0,
          advisoriesFetched: 0,
          skippedKnown: 0,
          truncated: false,
          candidates: [],
          notAffectedMatches: [],
          seenCandidateKeys: new Set<string>(),
          touchedAdvisories: new Map<string, { openedOrQueued: boolean }>(),
        };
        perOrg.set(orgId, state);
      }
      return state;
    };

    // 2. Query OSV for hits (if any packages were discovered) and collect all exposures before opening.
    const hits = queries.length > 0 ? await deps.osv.queryBatch(queries) : [];
    for (const hit of hits) {
      const targets = [...new Set(hit.packageIndexes.flatMap((i) => owners[i] ?? []))].filter(
        (t) => !scopedOrgId || t.orgId === scopedOrgId,
      );
      const pending: SecurityTargetRecord[] = [];
      for (const target of targets) {
        const state = await orgState(target.orgId);
        if (knownIdentities(target.targetId, [...state.incidents, ...state.answered], state.advisories).has(hit.vulnId)) {
          result.skippedKnown += 1;
          state.skippedKnown += 1;
        } else {
          pending.push(target);
        }
      }
      if (pending.length === 0) continue;
      if (result.advisoriesFetched >= budget.maxAdvisories) {
        result.truncated = true;
        for (const t of pending) {
          const state = await orgState(t.orgId);
          state.truncated = true;
        }
        log(`osv-watchdog: advisory budget ${budget.maxAdvisories} reached`);
        break;
      }

      let raw: unknown;
      let core: OsvAdvisoryCore;
      let identities: string[];
      try {
        raw = await deps.osv.getVuln(hit.vulnId);
        result.advisoriesFetched += 1;
        core = parseOsvAdvisory(raw, { fallbackSeverity: 'MEDIUM' });
        identities = [core.advisoryId, ...core.aliases];
      } catch {
        log(`osv-watchdog: skipped ${hit.vulnId} (unreadable or unsupported record)`);
        continue;
      }

      const fetchedOrgIds = new Set<string>();
      const rawJson = JSON.stringify(raw);
      for (const target of pending) {
        const state = await orgState(target.orgId);
        if (!fetchedOrgIds.has(target.orgId)) {
          fetchedOrgIds.add(target.orgId);
          state.advisoriesFetched += 1;
          if (deps.advisories.upsertReceived) {
            const upserted = await deps.advisories
              .upsertReceived(systemCtx(target.orgId, nowIso), {
                core,
                rawPayloadJson: rawJson,
                nowIso,
              })
              .catch(() => null);
            if (upserted) {
              const idx = state.advisories.findIndex((a) => a.advisoryId === core.advisoryId);
              if (idx >= 0) state.advisories[idx] = upserted.record;
              else state.advisories.push(upserted.record);
            }
          } else if (!state.advisories.some((a) => a.advisoryId === core.advisoryId)) {
            state.advisories.push({
              id: `adv_mem_${core.advisoryId}`,
              orgId: target.orgId,
              advisoryId: core.advisoryId,
              aliases: core.aliases,
              ecosystem: core.ecosystem,
              packageName: core.package,
              severity: core.severity,
              rawPayloadJson: rawJson,
              digest: null,
              status: 'received',
              receivedAt: nowIso,
            });
          }
        }

        const known = knownIdentities(target.targetId, [...state.incidents, ...state.answered], state.advisories);
        if (
          identities.some(
            (id) => known.has(id) || state.seenCandidateKeys.has(`${target.targetId}\u0000${id}`),
          )
        ) {
          result.skippedKnown += 1;
          state.skippedKnown += 1;
          continue;
        }

        const targetRoot = targetRootByKey.get(`${target.orgId}\u0000${target.targetId}`);
        if (!targetRoot) continue;
        if (!state.touchedAdvisories.has(core.advisoryId)) {
          state.touchedAdvisories.set(core.advisoryId, { openedOrQueued: false });
        }

        try {
          const exposure = assessExposure(core, target.manifest, targetRoot);
          if (!exposure.affected) {
            state.notAffectedMatches.push({ raw, core, target });
            continue;
          }
          for (const id of identities) {
            state.seenCandidateKeys.add(`${target.targetId}\u0000${id}`);
          }
          state.candidates.push({ raw, core, target, targetRoot, exposure });
        } catch {
          log(`osv-watchdog: exposure check for ${hit.vulnId} on ${target.targetId} failed`);
        }
      }
    }

    // 3. Re-hydrate previously persisted `queued_by_impact` assessments so they drain automatically.
    const orgIdsToCheck = scopedOrgId
      ? [scopedOrgId]
      : [...new Set(targetList.map((t) => t.orgId))];
    if (deps.watchdogRepo) {
      for (const orgId of orgIdsToCheck) {
        const queuedRows = await deps.watchdogRepo.listQueuedAssessments(
          orgId,
          tickOptions?.targetIds,
        );
        if (queuedRows.length === 0) continue;
        const state = await orgState(orgId);
        const advisoryById = new Map(state.advisories.map((a) => [a.advisoryId, a]));

        for (const qRow of queuedRows) {
          const targetKey = `${orgId}\u0000${qRow.targetId}`;
          const target = targetByKey.get(targetKey);
          const targetRoot = targetRootByKey.get(targetKey);
          if (!target || !targetRoot) continue;

          const advRecord = advisoryById.get(qRow.advisoryId);
          if (!advRecord?.rawPayloadJson) continue;

          let raw: unknown;
          let core: OsvAdvisoryCore;
          try {
            raw = JSON.parse(advRecord.rawPayloadJson) as unknown;
            core = parseOsvAdvisory(raw, { fallbackSeverity: 'MEDIUM' });
          } catch {
            continue;
          }
          const identities = [core.advisoryId, ...core.aliases];
          const known = knownIdentities(target.targetId, [...state.incidents, ...state.answered], state.advisories);
          if (identities.some((id) => known.has(id))) {
            const matchingInc = state.incidents.find(
              (inc) => inc.targetId === target.targetId && inc.advisoryId && identities.includes(inc.advisoryId),
            );
            if (matchingInc) {
              await deps.watchdogRepo.upsertAdvisoryAssessment({
                orgId,
                advisoryId: qRow.advisoryId,
                targetId: qRow.targetId,
                packageName: qRow.packageName,
                resolvedVersion: qRow.resolvedVersion,
                dependencyScope: qRow.dependencyScope,
                reachabilityTier: qRow.reachabilityTier,
                systemImpactLevel: qRow.systemImpactLevel,
                systemImpactScore: qRow.systemImpactScore,
                disposition: 'already_open',
                incidentId: matchingInc.id ?? null,
                matchedEntrypoints: qRow.matchedEntrypoints,
                hasAuthGuard: qRow.hasAuthGuard,
                structuralSignals: qRow.structuralSignals,
                rationale: qRow.rationale,
                assessedAt: nowIso,
              });
            }
            continue;
          }
          if (
            identities.some((id) => state.seenCandidateKeys.has(`${target.targetId}\u0000${id}`))
          ) {
            continue;
          }
          if (!state.touchedAdvisories.has(core.advisoryId)) {
            state.touchedAdvisories.set(core.advisoryId, { openedOrQueued: false });
          }

          try {
            const exposure = assessExposure(core, target.manifest, targetRoot);
            if (!exposure.affected) {
              await deps.watchdogRepo.upsertAdvisoryAssessment({
                orgId,
                advisoryId: core.advisoryId,
                targetId: target.targetId,
                packageName: qRow.packageName,
                resolvedVersion: qRow.resolvedVersion,
                dependencyScope: qRow.dependencyScope,
                reachabilityTier: qRow.reachabilityTier,
                systemImpactLevel: 'NONE',
                systemImpactScore: 0,
                disposition: 'not_affected',
                incidentId: null,
                matchedEntrypoints: [],
                hasAuthGuard: false,
                structuralSignals: [],
                rationale: exposure.reason,
                assessedAt: nowIso,
              });
              continue;
            }
            for (const id of identities) {
              state.seenCandidateKeys.add(`${target.targetId}\u0000${id}`);
            }
            state.candidates.push({ raw, core, target, targetRoot, exposure });
          } catch {
            // Keep queued if lockfile temporarily unreadable.
          }
        }
      }
    }

    // 4. Contextual scoring, filtering, sorting by systemImpactScore DESC, and opening within budget.
    const targetCtxCache = new Map<string, ContextualTargetContext>();
    let totalQueuedCount = 0;
    let totalFilteredCount = 0;

    for (const [orgId, state] of perOrg) {
      const actionable: AssessedCandidate[] = [];

      for (const candidate of state.candidates) {
        const ctxKey = `${orgId}\u0000${candidate.target.targetId}`;
        let targetCtx = targetCtxCache.get(ctxKey);
        if (!targetCtx) {
          targetCtx = deps.resolveTargetContext
            ? await deps
                .resolveTargetContext(orgId, candidate.target, candidate.targetRoot)
                .catch(() => ({
                  targetId: candidate.target.targetId,
                  targetRoot: candidate.targetRoot,
                  manifest: candidate.target.manifest,
                }))
            : {
                targetId: candidate.target.targetId,
                targetRoot: candidate.targetRoot,
                manifest: candidate.target.manifest,
              };
          targetCtxCache.set(ctxKey, targetCtx);
        }

        const contextual = assessContextualAdvisoryImpact(
          candidate.core,
          candidate.exposure,
          targetCtx,
        );

        if (!contextual.shouldOpenIncident) {
          const disposition =
            contextual.reachabilityTier === 'dev_only_dep'
              ? 'filtered_dev_only'
              : 'filtered_uncalled';
          if (deps.watchdogRepo) {
            await deps.watchdogRepo.upsertAdvisoryAssessment({
              orgId,
              advisoryId: contextual.advisoryId,
              targetId: contextual.targetId,
              packageName: contextual.packageName,
              resolvedVersion: contextual.resolvedVersion,
              dependencyScope: contextual.dependencyScope,
              reachabilityTier: contextual.reachabilityTier,
              systemImpactLevel: contextual.systemImpactLevel,
              systemImpactScore: contextual.systemImpactScore,
              disposition,
              incidentId: null,
              matchedEntrypoints: contextual.matchedEntrypoints,
              hasAuthGuard: contextual.hasAuthGuard,
              structuralSignals: contextual.structuralSignals,
              rationale: contextual.rationale,
              assessedAt: nowIso,
            });
          }
          state.filteredCount += 1;
          totalFilteredCount += 1;
          continue;
        }

        state.actionableFound += 1;
        actionable.push({ ...candidate, contextual });
      }

      // Rank actionable items strictly by contextual systemImpactScore DESC (CVSS only tie-breaks).
      actionable.sort((a, b) => {
        if (b.contextual.systemImpactScore !== a.contextual.systemImpactScore) {
          return b.contextual.systemImpactScore - a.contextual.systemImpactScore;
        }
        const cvssDiff = (b.core.cvss ?? 0) - (a.core.cvss ?? 0);
        if (cvssDiff !== 0) return cvssDiff;
        return a.core.advisoryId.localeCompare(b.core.advisoryId);
      });

      for (const item of actionable) {
        const { core, target, contextual } = item;
        const identities = [core.advisoryId, ...core.aliases];
        const known = knownIdentities(target.targetId, [...state.incidents, ...state.answered], state.advisories);
        if (identities.some((id) => known.has(id))) {
          result.skippedKnown += 1;
          state.skippedKnown += 1;
          continue;
        }

        const touched = state.touchedAdvisories.get(core.advisoryId);
        if (state.incidentsOpened >= budget.maxNewIncidents) {
          result.truncated = true;
          state.truncated = true;
          state.queuedCount += 1;
          totalQueuedCount += 1;
          if (touched) touched.openedOrQueued = true;
          if (deps.watchdogRepo) {
            await deps.watchdogRepo.upsertAdvisoryAssessment({
              orgId,
              advisoryId: contextual.advisoryId,
              targetId: contextual.targetId,
              packageName: contextual.packageName,
              resolvedVersion: contextual.resolvedVersion,
              dependencyScope: contextual.dependencyScope,
              reachabilityTier: contextual.reachabilityTier,
              systemImpactLevel: contextual.systemImpactLevel,
              systemImpactScore: contextual.systemImpactScore,
              disposition: 'queued_by_impact',
              incidentId: null,
              matchedEntrypoints: contextual.matchedEntrypoints,
              hasAuthGuard: contextual.hasAuthGuard,
              structuralSignals: contextual.structuralSignals,
              rationale: contextual.rationale,
              assessedAt: nowIso,
            });
          }
          continue;
        }

        try {
          const importOpts: ImportAdvisoryOptions = deps.watchdogRepo
            ? {
                targetIds: [target.targetId],
                allowUnscoredFallback: true,
                skipContextualAssessment: true,
              }
            : { targetIds: [target.targetId] };
          const imported = await deps.intel.importAdvisory(
            systemCtx(orgId, nowIso),
            item.raw,
            importOpts,
          );
          for (const outcome of imported.results) {
            if (outcome.outcome === 'campaign_started' || outcome.outcome === 'campaign_running') {
              // Design §6: the advisory chain now runs; an incident opens only if the Arbiter
              // confirms an exploit, and every other exit is a VEX statement. A started chain
              // spends the same per-tick budget a new incident used to (it is what costs tokens).
              if (outcome.outcome === 'campaign_started') {
                result.incidentsOpened += 1;
                state.incidentsOpened += 1;
              }
              if (touched) touched.openedOrQueued = true;
              if (deps.watchdogRepo) {
                await deps.watchdogRepo.upsertAdvisoryAssessment({
                  orgId,
                  advisoryId: contextual.advisoryId,
                  targetId: contextual.targetId,
                  packageName: contextual.packageName,
                  resolvedVersion: contextual.resolvedVersion,
                  dependencyScope: contextual.dependencyScope,
                  reachabilityTier: contextual.reachabilityTier,
                  systemImpactLevel: contextual.systemImpactLevel,
                  systemImpactScore: contextual.systemImpactScore,
                  disposition: 'campaign_started',
                  incidentId: null,
                  matchedEntrypoints: contextual.matchedEntrypoints,
                  hasAuthGuard: contextual.hasAuthGuard,
                  structuralSignals: contextual.structuralSignals,
                  rationale: contextual.rationale,
                  assessedAt: nowIso,
                });
              }
            } else if (outcome.outcome === 'already_open') {
              if (touched) touched.openedOrQueued = true;
              if (deps.watchdogRepo) {
                await deps.watchdogRepo.upsertAdvisoryAssessment({
                  orgId,
                  advisoryId: contextual.advisoryId,
                  targetId: contextual.targetId,
                  packageName: contextual.packageName,
                  resolvedVersion: contextual.resolvedVersion,
                  dependencyScope: contextual.dependencyScope,
                  reachabilityTier: contextual.reachabilityTier,
                  systemImpactLevel: contextual.systemImpactLevel,
                  systemImpactScore: contextual.systemImpactScore,
                  disposition: 'already_open',
                  incidentId: outcome.incidentId,
                  matchedEntrypoints: contextual.matchedEntrypoints,
                  hasAuthGuard: contextual.hasAuthGuard,
                  structuralSignals: contextual.structuralSignals,
                  rationale: contextual.rationale,
                  assessedAt: nowIso,
                });
              }
            }
          }
          if (!state.advisories.some((a) => a.advisoryId === imported.advisory.advisoryId)) {
            state.advisories.push({ ...imported.advisory, rawPayloadJson: '' });
          }
        } catch {
          log(`osv-watchdog: import of ${core.advisoryId} for ${target.targetId} failed`);
        }
      }

      for (const nonAffected of state.notAffectedMatches) {
        try {
          const importOpts: ImportAdvisoryOptions = deps.watchdogRepo
            ? {
                targetIds: [nonAffected.target.targetId],
                allowUnscoredFallback: true,
                skipContextualAssessment: true,
              }
            : { targetIds: [nonAffected.target.targetId] };
          await deps.intel.importAdvisory(
            systemCtx(orgId, nowIso),
            nonAffected.raw,
            importOpts,
          );
        } catch {
          log(
            `osv-watchdog: not_affected recording for ${nonAffected.core.advisoryId} on ${nonAffected.target.targetId} failed`,
          );
        }
      }

      if (deps.advisories.updateStatus) {
        for (const [advisoryId, info] of state.touchedAdvisories) {
          if (info.openedOrQueued) continue;
          const existingAdv = state.advisories.find((a) => a.advisoryId === advisoryId);
          const hasAnyIncident = state.incidents.some((inc) => inc.advisoryId === advisoryId);
          if (!hasAnyIncident && existingAdv?.status !== 'incident_opened') {
            await deps.advisories.updateStatus(orgId, advisoryId, 'not_affected').catch(() => undefined);
          }
        }
      }
    }

    if (deps.watchdogRepo || totalQueuedCount > 0 || totalFilteredCount > 0) {
      result.queuedCount = totalQueuedCount;
      result.filteredCount = totalFilteredCount;
    }

    if (deps.watchdogRepo) {
      const trigger = tickOptions?.trigger ?? 'scheduled';
      for (const orgId of orgIdsToCheck) {
        const state = perOrg.get(orgId);
        const orgTargetIds =
          tickOptions?.targetIds && tickOptions.targetIds.length > 0
            ? tickOptions.targetIds
            : targetList.filter((t) => t.orgId === orgId).map((t) => t.targetId);
        await deps.watchdogRepo.recordPollRun({
          orgId,
          trigger,
          targetIds: orgTargetIds,
          packagesQueried: scopedOrgId
            ? result.packagesQueried
            : (packagesByOrg.get(orgId)?.size ?? 0),
          advisoriesFetched: state?.advisoriesFetched ?? 0,
          actionableFound: state?.actionableFound ?? 0,
          incidentsOpened: state?.incidentsOpened ?? 0,
          queuedCount: state?.queuedCount ?? 0,
          filteredDevOrUncalled: state?.filteredCount ?? 0,
          skippedKnown: state?.skippedKnown ?? 0,
          truncated: scopedOrgId ? result.truncated : (state?.truncated ?? false),
          completedAt: nowIso,
        });
      }
    }

    return result;
  }

  return {
    tick(orgId?: string, tickOptions?: WatchdogTickOptions): Promise<WatchdogTickResult> {
      return runTick(orgId, tickOptions);
    },
    tickForOrg(orgId: string, tickOptions?: WatchdogTickOptions): Promise<WatchdogTickResult> {
      return runTick(orgId, tickOptions);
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

  async function tickForOrg(
    orgId: string,
    tickOptions?: WatchdogTickOptions,
  ): Promise<WatchdogTickResult> {
    if (runningGlobal || runningByOrg.has(orgId)) {
      throw new ConflictError('OSV watchdog poll is already in progress');
    }
    const p = watchdog.tickForOrg(orgId, tickOptions);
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

  async function tick(
    orgId?: string,
    tickOptions?: WatchdogTickOptions,
  ): Promise<WatchdogTickResult | undefined> {
    if (orgId) {
      if (runningGlobal || runningByOrg.has(orgId)) return undefined;
      try {
        return await tickForOrg(orgId, tickOptions);
      } catch {
        deps.log?.(`osv-watchdog (${orgId}): tick failed (OSV unreachable or refused)`);
        return undefined;
      }
    }
    if (runningGlobal || runningByOrg.size > 0) return undefined;
    runningGlobal = watchdog.tick(undefined, tickOptions);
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
      let cached = orgId ? (lastTickByOrg.get(orgId) ?? null) : lastTick;
      if (!cached && deps.watchdogRepo) {
        const latest = deps.watchdogRepo.getLatestPollRunSync(orgId);
        if (latest) {
          cached = {
            packagesQueried: latest.packagesQueried,
            advisoriesFetched: latest.advisoriesFetched,
            incidentsOpened: latest.incidentsOpened,
            skippedKnown: latest.skippedKnown,
            truncated: latest.truncated,
            queuedCount: latest.queuedCount,
            filteredCount: latest.filteredDevOrUncalled,
            completedAt: latest.completedAt,
          };
          if (orgId) lastTickByOrg.set(orgId, cached);
          else lastTick = cached;
        }
      }
      return {
        intervalMs,
        inFlight: orgId
          ? runningGlobal !== undefined || runningByOrg.has(orgId)
          : runningGlobal !== undefined || runningByOrg.size > 0,
        lastTick: cached,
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
