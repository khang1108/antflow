import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors';
import type { AuditRepository } from '../../core/auditRepository';
import type { RequestContext } from '../../core/context';
import type { Clock } from '../../core/security/ports';
import { advisoryDigestSchema, type AdvisoryDigest, type ReachablePath } from '../../contracts/incident';
import { deriveBusinessFunctions, findDependencyReachability } from '../../engine/code-graph/analyze/dependencyReachability';
import type { SecurityCodeGraph } from '../../engine/code-graph/types';
import type { WorkerModelResolver } from '../../integrations/llm/modelRegistry';
import type { CapabilityGrantRepository } from '../../platform/workers/capabilityGrant.repository';
import { ensureCoreWorker, requireCoreProfile } from '../../platform/workers/coreWorkers';
import { enforceWorkerGate } from '../../platform/workers/iamGate';
import type { WorkerService } from '../../platform/workers/workers.service';
import { deterministicThreatIntelFallback, runThreatIntel, type ThreatIntelFields } from '../../workforce/roles/threat-intel-analyst/threatIntel';
import { normalizePypiName, readLockfileGraph, traceDirectImporters } from '../signals/intel/lockfile';
import type { OsvAdvisoryCore } from '../signals/intel/osv';
import { verifyPackageSymbols } from '../signals/intel/symbolVerifier';
import type { CampaignUsageLedger } from './campaignUsage';

/**
 * Design §6 steps 1-2 evidence, deterministic first: the AdvisoryDigest (OSV fields; the Threat
 * Intel Analyst only proposes symbols/class/summary, and symbols are statically verified against
 * the installed package) and dependency reachability over the code graph.
 */

export interface AdvisoryDigestDeps {
  workers: WorkerService;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  worktreesRoot: string;
  resolveWorkerModel: WorkerModelResolver;
}

export interface BuiltAdvisoryDigest {
  digest: AdvisoryDigest;
  intelMode: 'llm' | 'fallback_no_grant';
  analystId: string;
  unverifiedSymbols: number;
}

export async function buildAdvisoryDigest(
  deps: AdvisoryDigestDeps,
  input: {
    ctx: RequestContext;
    core: OsvAdvisoryCore;
    targetRoot: string;
    matchedPackage: string;
    accountableHumanId: string;
    usage?: CampaignUsageLedger;
  },
): Promise<BuiltAdvisoryDigest> {
  const { ctx, core } = input;
  // The advisory is read by the Threat Intel Analyst, so the IAM gate checks that worker's grants.
  let fields: ThreatIntelFields = deterministicThreatIntelFallback(core);
  let intelMode: BuiltAdvisoryDigest['intelMode'] = 'llm';
  const analyst = await ensureCoreWorker(deps.workers, ctx, 'threat-intel-analyst', input.accountableHumanId, {
    workspaceRoot: deps.worktreesRoot,
  });
  try {
    await enforceWorkerGate(
      {
        orgId: ctx.orgId,
        workerId: analyst.id,
        correlationId: ctx.correlationId,
        capabilityGrantRepository: deps.capabilityGrantRepository,
        auditRepository: deps.auditRepository,
        clock: deps.clock,
      },
      { actionScope: 'intel:advisory:read', resourceScope: 'intel:advisory:osv', targetType: 'security_advisory', targetId: core.advisoryId },
    );
  } catch (error) {
    // A suspended analyst or a missing/denied grant means "no LLM", never "skip triage".
    if (!(error instanceof ForbiddenError || error instanceof ConflictError)) throw error;
    intelMode = 'fallback_no_grant';
  }
  if (intelMode === 'llm') {
    const resolved = await deps.resolveWorkerModel(
      ctx.orgId,
      analyst.runtimeBindingRef,
      requireCoreProfile('threat-intel-analyst').defaultEffort,
    );
    fields = await runThreatIntel(resolved.model, core, {
      callSettings: resolved.callSettings,
      onUsage: async (u) => {
        input.usage?.addLlm('threat-intel-analyst', resolved.modelId, u.inputTokens, u.outputTokens);
      },
    });
  }

  const matched = core.affectedPackages.find((entry) => entry.package === input.matchedPackage);
  if (!matched) throw new NotFoundError(`Advisory ${core.advisoryId} does not cover package '${input.matchedPackage}'`);
  const symbols = verifyPackageSymbols(input.targetRoot, matched.package, fields.vulnerableSymbols, `${core.summary}\n${core.details}`);
  // Any symbol that fails verification makes the whole list suspect: reachability then runs in
  // conservative mode (every import of the package counts) instead of trusting a subset.
  const symbolsVerified = symbols.verified.length > 0 && symbols.unverified.length === 0;
  const digest = advisoryDigestSchema.parse({
    advisoryId: core.advisoryId,
    aliases: core.aliases,
    ecosystem: matched.ecosystem,
    package: matched.package,
    affectedRanges: matched.affectedRanges,
    fixedVersions: matched.fixedVersions,
    vulnerableSymbols: symbols.verified,
    symbolsVerified,
    vulnClass: fields.vulnClass,
    severity: core.severity,
    ...(core.cvss !== undefined ? { cvss: core.cvss } : {}),
    publishedAt: core.publishedAt,
    summary: fields.summary,
  });
  return { digest, intelMode, analystId: analyst.id, unverifiedSymbols: symbols.unverified.length };
}

/** Ecosystems whose code we cannot graph: matching is real, reachability is not provable. */
export const UNGRAPHABLE_ECOSYSTEMS: ReadonlySet<string> = new Set(['maven', 'packagist']);

function reachabilityWithAliases(
  graph: SecurityCodeGraph,
  ecosystem: string,
  pkg: string,
  symbols: readonly string[],
  symbolsVerified: boolean,
): ReachablePath[] {
  const candidateNames = new Set<string>([pkg]);
  if (ecosystem === 'pypi') {
    const targetNorm = normalizePypiName(pkg);
    for (const call of graph.externalCalls) {
      if (normalizePypiName(call.packageName) === targetNorm) candidateNames.add(call.packageName);
    }
  }
  const seen = new Set<string>();
  const out: ReachablePath[] = [];
  for (const name of candidateNames) {
    for (const p of findDependencyReachability(graph, { package: name, symbols, symbolsVerified })) {
      const key = `${p.entrypoint}|${p.callSite}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(p);
      }
    }
  }
  return out;
}

export interface AdvisoryReachability {
  reachablePaths: ReachablePath[];
  businessFunctions: string[];
  matchMode: 'transitive_importer' | 'verified_symbols' | 'any_package_call';
  directImporters: string[];
}

/**
 * Entrypoint paths that reach a call of the vulnerable package symbols, including via the direct
 * lockfile importers when the advisory is in a transitive dependency.
 */
export function assessAdvisoryReachability(input: {
  graph: SecurityCodeGraph;
  digest: AdvisoryDigest;
  targetRoot: string;
  lockfilePath: string | null;
}): AdvisoryReachability {
  const { graph, digest } = input;
  let reachablePaths = reachabilityWithAliases(graph, digest.ecosystem, digest.package, digest.vulnerableSymbols, digest.symbolsVerified);
  let directImporters: string[] = [];
  let viaTransitiveImporter = false;
  if (reachablePaths.length === 0 && input.lockfilePath) {
    try {
      directImporters = traceDirectImporters(readLockfileGraph(input.targetRoot, input.lockfilePath), digest.package);
      const seen = new Set<string>();
      const transitivePaths: ReachablePath[] = [];
      for (const importer of directImporters) {
        for (const p of reachabilityWithAliases(graph, digest.ecosystem, importer, [], false)) {
          const key = `${p.entrypoint}|${p.callSite}`;
          if (!seen.has(key)) {
            seen.add(key);
            transitivePaths.push(p);
          }
        }
      }
      if (transitivePaths.length > 0) {
        reachablePaths = transitivePaths;
        viaTransitiveImporter = true;
      }
    } catch {
      // Lockfile unreadable or unsupported for transitive tracing: keep the direct result.
    }
  }
  return {
    reachablePaths,
    businessFunctions: deriveBusinessFunctions(reachablePaths),
    matchMode: viaTransitiveImporter ? 'transitive_importer' : digest.symbolsVerified ? 'verified_symbols' : 'any_package_call',
    directImporters,
  };
}
