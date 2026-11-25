import { existsSync } from 'node:fs';
import type { SecurityTargetsRepository } from '../../targets/targets.repository';
import type { TargetManifest } from '../contracts/types';
import { resolveContainedPath } from '../guardrails/pathContainment';
import { loadSandboxEnv } from './envResolver';
import {
  buildFleetKnowledgeGraph,
  queryFleetKnowledgeGraph,
  renderFleetGraphReport,
  type CrossServiceAttackPath,
  type CrossServiceLink,
  type FleetDependencyUsage,
  type FleetGraphQueryInput,
  type FleetKnowledgeGraph,
  type FleetServiceInput,
} from './fleetGraph';
import { buildSecurityCodeGraph } from './index';

export interface FleetTargetDescriptor {
  targetId: string;
  workspaceRoot: string;
  topology?: TargetManifest['topology'];
  sourceRoots?: readonly string[];
  envFile?: string;
}

export interface FleetGraphServiceOptions {
  fixturesRoot: string;
  targetsRepo?: Pick<SecurityTargetsRepository, 'listByOrg'>;
  listOrgTargets?: (orgId: string) => Promise<FleetTargetDescriptor[]> | FleetTargetDescriptor[];
}

export interface FleetGraphResult {
  orgId: string;
  fleet: FleetKnowledgeGraph;
  report: string;
  cached: boolean;
}

/**
 * Discovers org-registered targets via `targetsRepo.listByOrg(orgId)` (strict tenant isolation —
 * never enumerates `fixturesRoot` across tenants), builds per-repo `SecurityCodeGraph` instances
 * (0 LLM tokens), and stitches them into a `FleetKnowledgeGraph` with per-org caching.
 */
export class FleetGraphService {
  private readonly cache = new Map<string, { fleet: FleetKnowledgeGraph; report: string }>();

  constructor(private readonly options: FleetGraphServiceOptions) {}

  async getFleetGraph(orgId: string, opts?: { forceRefresh?: boolean }): Promise<FleetGraphResult> {
    if (!opts?.forceRefresh) {
      const hit = this.cache.get(orgId);
      if (hit) {
        return { orgId, fleet: hit.fleet, report: hit.report, cached: true };
      }
    }

    const targets = await this.resolveTargets(orgId);
    const serviceInputs: FleetServiceInput[] = [];

    for (const target of targets) {
      if (!existsSync(target.workspaceRoot)) continue;
      try {
        const envMap = loadSandboxEnv(target.workspaceRoot, target.envFile);
        const graph = buildSecurityCodeGraph({
          workspaceRoot: target.workspaceRoot,
          targetId: target.targetId,
          auditScope: 'full_service',
          sourceRoots: target.sourceRoots,
          envFile: target.envFile,
        });
        serviceInputs.push({
          targetId: target.targetId,
          graph,
          envMap,
          ...(target.topology ? { topology: target.topology } : {}),
        });
      } catch {
        // Skip unreadable or unsupported target workspaces gracefully
      }
    }

    const fleet = buildFleetKnowledgeGraph(serviceInputs);
    const report = renderFleetGraphReport(fleet);
    this.cache.set(orgId, { fleet, report });

    return { orgId, fleet, report, cached: false };
  }

  async queryFleetGraph(
    orgId: string,
    query: FleetGraphQueryInput,
    opts?: { forceRefresh?: boolean },
  ) {
    const { fleet } = await this.getFleetGraph(orgId, opts);
    return queryFleetKnowledgeGraph(fleet, query);
  }

  /**
   * Computes which child service teams (repos) are affected by a CVE or target/channel
   * incident, along with the shared cross-service channels they must coordinate on.
   */
  async planFleetDispatch(
    orgId: string,
    input: { package?: string; symbols?: readonly string[]; targetId?: string; channel?: string },
  ): Promise<{
    affectedServices: string[];
    sharedChannels: CrossServiceLink[];
    attackPaths: CrossServiceAttackPath[];
    cveUsages: FleetDependencyUsage[];
  }> {
    const { fleet } = await this.getFleetGraph(orgId);
    const affectedSet = new Set<string>();
    let cveUsages: FleetDependencyUsage[] = [];

    if (input.package) {
      const usages = fleet.fleetDependencyIndex[input.package] ?? [];
      cveUsages =
        input.symbols && input.symbols.length > 0
          ? usages.filter((u) => u.member === undefined || input.symbols?.includes(u.member))
          : usages;
      for (const u of cveUsages) affectedSet.add(u.targetId);
    }

    if (input.targetId) {
      affectedSet.add(input.targetId);
    }

    const sharedChannels = fleet.crossServiceLinks.filter((l) => {
      if (input.channel && !l.channelName.includes(input.channel)) return false;
      if (affectedSet.size > 0) {
        return affectedSet.has(l.producerServiceId) || affectedSet.has(l.consumerServiceId);
      }
      return true;
    });

    for (const link of sharedChannels) {
      affectedSet.add(link.producerServiceId);
      affectedSet.add(link.consumerServiceId);
    }

    const attackPaths = fleet.crossServiceAttackPaths.filter(
      (p) =>
        affectedSet.size === 0 ||
        affectedSet.has(p.producerServiceId) ||
        affectedSet.has(p.consumerServiceId),
    );

    return {
      affectedServices: [...affectedSet],
      sharedChannels,
      attackPaths,
      cveUsages,
    };
  }

  invalidate(orgId: string): void {
    this.cache.delete(orgId);
  }

  private async resolveTargets(orgId: string): Promise<FleetTargetDescriptor[]> {
    if (this.options.listOrgTargets) {
      return this.options.listOrgTargets(orgId);
    }
    if (!this.options.targetsRepo) {
      // Fail closed: never enumerate fixturesRoot across tenants without org-scoped targetsRepo.
      return [];
    }

    const records = await this.options.targetsRepo.listByOrg(orgId);
    const out: FleetTargetDescriptor[] = [];
    for (const rec of records) {
      try {
        const workspaceRoot = resolveContainedPath(this.options.fixturesRoot, rec.targetId, {
          mustExist: true,
          allowRoot: false,
        });
        out.push({
          targetId: rec.targetId,
          workspaceRoot,
          envFile: rec.manifest.runtime.envFile,
          ...(rec.manifest.sourceRoots ? { sourceRoots: rec.manifest.sourceRoots } : {}),
          ...(rec.manifest.topology ? { topology: rec.manifest.topology } : {}),
        });
      } catch {
        continue;
      }
    }
    return out;
  }
}
