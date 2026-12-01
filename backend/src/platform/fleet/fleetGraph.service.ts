import { existsSync } from 'node:fs';
import { NotFoundError } from '../../core/errors';
import type { VaultCrypto } from '../../core/security';
import { decryptTargetDotEnv } from '../targets/targetEnvVault';
import type { SecurityTargetsRepository } from '../targets/targets.repository';
import type { TargetLanguage, TargetManifest } from '../../contracts/types';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import type { SecretRedactor } from '../../engine/guardrails/secretRedactor';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import { loadSandboxEnv } from '../../engine/code-graph/detect/envResolver';
import {
  buildFleetKnowledgeGraph,
  canonicalizeChannelMatchKey,
  queryFleetKnowledgeGraph,
  renderFleetGraphReport,
  type CrossServiceAttackPath,
  type CrossServiceLink,
  type FleetDependencyUsage,
  type FleetGraphQueryInput,
  type FleetKnowledgeGraph,
  type FleetServiceInput,
} from '../../engine/code-graph/fleetGraph';
import {
  extractContainedCodeSnippet,
  projectSecurityCodeGraph,
  type SecurityGraphLens,
  type TargetCodeGraphResponse,
  type TargetCodeSnippetResponse,
} from '../../engine/code-graph/views/graphProjection';
import { buildSecurityCodeGraph } from '../../engine/code-graph/index';
import type { SecurityCodeGraph } from '../../engine/code-graph/types';

export interface FleetTargetDescriptor {
  targetId: string;
  workspaceRoot: string;
  language?: TargetLanguage;
  topology?: TargetManifest['topology'];
  sourceRoots?: readonly string[];
  envFile?: string;
  envOverrides?: Readonly<Record<string, string>>;
}

export interface FleetGraphServiceOptions {
  targetsRoot: string;
  targetsRepo?: Pick<SecurityTargetsRepository, 'listByOrg'> &
    Partial<Pick<SecurityTargetsRepository, 'getByTargetId' | 'getEncryptedEnv'>>;
  vaultCrypto?: VaultCrypto;
  listOrgTargets?: (orgId: string) => Promise<FleetTargetDescriptor[]> | FleetTargetDescriptor[];
  redactor?: SecretRedactor;
}

export interface FleetGraphResult {
  orgId: string;
  fleet: FleetKnowledgeGraph;
  report: string;
  cached: boolean;
}

interface CachedTargetGraph {
  language: TargetLanguage;
  workspaceRoot: string;
  graph: SecurityCodeGraph;
}

const sharedFleetGraphServices = new WeakMap<object, FleetGraphService>();

export function registerSharedFleetGraphService(
  targetsRepo: object,
  service: FleetGraphService,
): void {
  sharedFleetGraphServices.set(targetsRepo, service);
}

export function getSharedFleetGraphService(
  targetsRepo: object | undefined,
): FleetGraphService | undefined {
  return targetsRepo ? sharedFleetGraphServices.get(targetsRepo) : undefined;
}

/**
 * Discovers org-registered targets via `targetsRepo.listByOrg(orgId)` (strict tenant isolation —
 * never enumerates `targetsRoot` across tenants), builds per-repo `SecurityCodeGraph` instances
 * (0 LLM tokens), and stitches them into a `FleetKnowledgeGraph` and L2 projected lens graphs
 * with per-org caching.
 */
export class FleetGraphService {
  private readonly cache = new Map<string, { fleet: FleetKnowledgeGraph; report: string }>();
  private readonly targetCache = new Map<string, CachedTargetGraph>();
  private readonly redactor: SecretRedactor;

  constructor(private readonly options: FleetGraphServiceOptions) {
    this.redactor = options.redactor ?? createSecretRedactor();
  }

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
        const diskEnvMap = loadSandboxEnv(target.workspaceRoot, target.envFile);
        const envMap: Record<string, string> = { ...diskEnvMap };
        if (target.envOverrides) {
          for (const [k, v] of Object.entries(target.envOverrides)) {
            envMap[k] = this.redactor.redact(v);
          }
        }
        const graph = buildSecurityCodeGraph({
          workspaceRoot: target.workspaceRoot,
          targetId: target.targetId,
          auditScope: 'full_service',
          sourceRoots: target.sourceRoots,
          envFile: target.envFile,
          envOverrides: target.envOverrides,
        });
        this.targetCache.set(this.targetCacheKey(orgId, target.targetId), {
          language: target.language ?? 'node_ts',
          workspaceRoot: target.workspaceRoot,
          graph,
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

  async getTargetProjectedGraph(
    orgId: string,
    targetId: string,
    opts: {
      lens: SecurityGraphLens;
      includeGuarded?: boolean;
      cveFilter?: { package: string; symbols?: readonly string[] };
      shieldByRoutePath?: ReadonlyMap<string, 'active' | 'pending_approval'>;
      diffFilesOverride?: readonly string[];
      forceRefresh?: boolean;
    },
  ): Promise<TargetCodeGraphResponse> {
    const target = await this.resolveSingleTarget(orgId, targetId);
    const key = this.targetCacheKey(orgId, targetId);
    let entry = opts.forceRefresh ? undefined : this.targetCache.get(key);
    let cached = Boolean(entry);

    if (!entry) {
      cached = false;
      const graph = existsSync(target.workspaceRoot)
        ? buildSecurityCodeGraph({
            workspaceRoot: target.workspaceRoot,
            targetId: target.targetId,
            auditScope: 'full_service',
            sourceRoots: target.sourceRoots,
            envFile: target.envFile,
            envOverrides: target.envOverrides,
          })
        : {
            artifact: {
              targetId: target.targetId,
              auditScope: 'full_service' as const,
              stats: {
                files: 0,
                symbols: 0,
                entrypoints: 0,
                sinks: 0,
                attackPaths: 0,
                sharedStateContentions: 0,
              },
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
      entry = {
        language: target.language ?? 'node_ts',
        workspaceRoot: target.workspaceRoot,
        graph,
      };
      this.targetCache.set(key, entry);
    }

    const { fleet } = await this.getFleetGraph(orgId, { forceRefresh: opts.forceRefresh });
    const peerByChannelId = this.buildPeerChannelMap(targetId, entry.graph, fleet.crossServiceLinks);

    return projectSecurityCodeGraph({
      orgId,
      targetId,
      language: entry.language,
      graph: entry.graph,
      lens: opts.lens,
      cached,
      includeGuarded: opts.includeGuarded,
      cveFilter: opts.cveFilter,
      peerByChannelId,
      shieldByRoutePath: opts.shieldByRoutePath,
      diffFilesOverride: opts.diffFilesOverride,
    });
  }

  async getTargetCodeSnippet(
    orgId: string,
    targetId: string,
    query: { relativePath: string; line?: number; contextLines?: number },
  ): Promise<TargetCodeSnippetResponse> {
    const target = await this.resolveSingleTarget(orgId, targetId);
    return extractContainedCodeSnippet(target.workspaceRoot, targetId, query, this.redactor);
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
    const prefix = `${orgId}\u0000`;
    for (const key of this.targetCache.keys()) {
      if (key.startsWith(prefix)) {
        this.targetCache.delete(key);
      }
    }
  }

  getCachedTargetStats(
    orgId: string,
    targetId: string,
  ): {
    files: number;
    symbols: number;
    entrypoints: number;
    sinks: number;
    attackPaths: number;
  } | null {
    const hit = this.targetCache.get(this.targetCacheKey(orgId, targetId));
    if (!hit) return null;
    const { stats } = hit.graph.artifact;
    return {
      files: stats.files,
      symbols: stats.symbols,
      entrypoints: stats.entrypoints,
      sinks: stats.sinks,
      attackPaths: stats.attackPaths,
    };
  }

  private targetCacheKey(orgId: string, targetId: string): string {
    return `${orgId}\u0000${targetId}`;
  }

  private buildPeerChannelMap(
    targetId: string,
    graph: SecurityCodeGraph,
    links: readonly CrossServiceLink[],
  ): Map<string, string> {
    const map = new Map<string, string>();
    const channelNodes = graph.nodes.filter(
      (n) => n.kind === 'channel' && n.metadata?.channelProtocol && n.metadata.channelName,
    );
    for (const ch of channelNodes) {
      const proto = ch.metadata!.channelProtocol!;
      const matchKey = canonicalizeChannelMatchKey(proto, ch.metadata!.channelName!);
      for (const link of links) {
        if (link.protocol !== proto) continue;
        if (canonicalizeChannelMatchKey(link.protocol, link.channelName) !== matchKey) continue;
        if (link.producerServiceId === targetId) {
          map.set(ch.id, link.consumerServiceId);
          break;
        }
        if (link.consumerServiceId === targetId) {
          map.set(ch.id, link.producerServiceId);
          break;
        }
      }
    }
    return map;
  }

  private async resolveVaultedEnvOverrides(
    orgId: string,
    targetId: string,
  ): Promise<Readonly<Record<string, string>> | undefined> {
    if (!this.options.vaultCrypto || !this.options.targetsRepo?.getEncryptedEnv) {
      return undefined;
    }
    try {
      const encrypted = await this.options.targetsRepo.getEncryptedEnv(orgId, targetId);
      const parsed = decryptTargetDotEnv(this.options.vaultCrypto, encrypted);
      return parsed ? parsed.envMap : undefined;
    } catch {
      return undefined;
    }
  }

  private async resolveSingleTarget(orgId: string, targetId: string): Promise<FleetTargetDescriptor> {
    if (this.options.listOrgTargets) {
      const targets = await this.options.listOrgTargets(orgId);
      const match = targets.find((t) => t.targetId === targetId);
      if (!match) throw new NotFoundError(`Target '${targetId}' not found`);
      return match;
    }

    if (!this.options.targetsRepo) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    const rec = this.options.targetsRepo.getByTargetId
      ? await this.options.targetsRepo.getByTargetId(orgId, targetId)
      : (await this.options.targetsRepo.listByOrg(orgId)).find((r) => r.targetId === targetId) ?? null;

    if (!rec) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    const workspaceRoot = resolveContainedPath(this.options.targetsRoot, rec.targetId, {
      mustExist: true,
      allowRoot: false,
    });
    const envOverrides = await this.resolveVaultedEnvOverrides(orgId, rec.targetId);
    return {
      targetId: rec.targetId,
      workspaceRoot,
      language: rec.manifest.runtime.language,
      envFile: rec.manifest.runtime.envFile,
      ...(envOverrides ? { envOverrides } : {}),
      ...(rec.manifest.sourceRoots ? { sourceRoots: rec.manifest.sourceRoots } : {}),
      ...(rec.manifest.topology ? { topology: rec.manifest.topology } : {}),
    };
  }

  private async resolveTargets(orgId: string): Promise<FleetTargetDescriptor[]> {
    if (this.options.listOrgTargets) {
      return this.options.listOrgTargets(orgId);
    }
    if (!this.options.targetsRepo) {
      // Fail closed: never enumerate targetsRoot across tenants without org-scoped targetsRepo.
      return [];
    }

    const records = await this.options.targetsRepo.listByOrg(orgId);
    const out: FleetTargetDescriptor[] = [];
    for (const rec of records) {
      try {
        const workspaceRoot = resolveContainedPath(this.options.targetsRoot, rec.targetId, {
          mustExist: true,
          allowRoot: false,
        });
        const envOverrides = await this.resolveVaultedEnvOverrides(orgId, rec.targetId);
        out.push({
          targetId: rec.targetId,
          workspaceRoot,
          language: rec.manifest.runtime.language,
          envFile: rec.manifest.runtime.envFile,
          ...(envOverrides ? { envOverrides } : {}),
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
