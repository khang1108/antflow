import { ValidationError } from '../../core/errors';
import type { VaultCrypto } from '../../core/security';
import type { IncidentPipelineStep } from './incidentPipeline';
import { exposureReportSchema, type ReachablePath } from '../../contracts/incident';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { deriveBusinessFunctions, findDependencyReachability } from '../../engine/code-graph/dependencyReachability';
import { buildSecurityCodeGraph } from '../../engine/code-graph/index';
import type { SecurityCodeGraph } from '../../engine/code-graph/types';
import { normalizePypiName, readLockfileGraph, traceDirectImporters } from '../signals/intel/lockfile';
import { decryptTargetDotEnv } from '../../platform/targets/targetEnvVault';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';

export interface ReachabilityStepDeps {
  fixturesRoot: string;
  /** Used to read the target's declared runtime and vaulted env; without it only the ecosystem is checked. */
  targets?: Pick<SecurityTargetsRepository, 'getByTargetId'> &
    Partial<Pick<SecurityTargetsRepository, 'getEncryptedEnv'>>;
  vaultCrypto?: VaultCrypto;
}

/** Ecosystems whose code we cannot graph: matching is real, reachability is not provable. */
const UNGRAPHABLE_ECOSYSTEMS = new Set(['maven', 'packagist']);

function findReachabilityWithEcosystemAliases(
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
      if (normalizePypiName(call.packageName) === targetNorm) {
        candidateNames.add(call.packageName);
      }
    }
  }
  const seen = new Set<string>();
  const out: ReachablePath[] = [];
  for (const name of candidateNames) {
    for (const p of findDependencyReachability(graph, {
      package: name,
      symbols,
      symbolsVerified,
    })) {
      const key = `${p.entrypoint}|${p.callSite}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(p);
      }
    }
  }
  return out;
}

/**
 * Pipeline step "reachability": builds the target's code graph and looks for entrypoint
 * paths that reach a call of the vulnerable package symbols (including via direct lockfile
 * importers when the CVE is in a transitive dependency). No path means the advisory cannot
 * be triggered from outside, so the incident closes as `not_reachable`. Otherwise the
 * incident stays in `triaging` for the exploit stage.
 */
export function createReachabilityStep(deps: ReachabilityStepDeps): IncidentPipelineStep {
  return {
    name: 'reachability',
    appliesTo: ['triaging'],
    async run({ ctx, incident, incidents }) {
      // Hypothesis incidents carry their own entry points (recorded at intake).
      if (incident.source !== 'cve') return { kind: 'continue' };
      const { digest, exposure } = incident.detail;
      if (!digest) throw new ValidationError('Reachability requires an advisory digest');
      if (!exposure) throw new ValidationError('Reachability requires an exposure report');

      // Stop honestly: an exact version match on a runtime the code graph cannot read is reported
      // as such, never as "not reachable" (which would claim we looked).
      if (UNGRAPHABLE_ECOSYSTEMS.has(digest.ecosystem)) {
        return {
          kind: 'terminal',
          status: 'unsupported_runtime',
          reason: `${digest.package}@${exposure.resolvedVersion} is affected, but ${digest.ecosystem} code reachability is not supported yet`,
        };
      }
      const target = await deps.targets?.getByTargetId(ctx.orgId, incident.targetId);
      if (target?.manifest.runtime.language === 'other') {
        return {
          kind: 'terminal',
          status: 'unsupported_runtime',
          reason: `${digest.package}@${exposure.resolvedVersion} is affected, but the target runtime is not supported for reachability`,
        };
      }

      const targetRoot = resolveContainedPath(deps.fixturesRoot, incident.targetId, {
        mustExist: true,
        allowRoot: false,
      });
      const encryptedEnv =
        deps.vaultCrypto && deps.targets?.getEncryptedEnv
          ? await deps.targets.getEncryptedEnv(ctx.orgId, incident.targetId)
          : null;
      const vaultedEnv = deps.vaultCrypto ? decryptTargetDotEnv(deps.vaultCrypto, encryptedEnv) : null;
      const graph = buildSecurityCodeGraph({
        workspaceRoot: targetRoot,
        targetId: incident.targetId,
        auditScope: 'full_service',
        ...(target?.manifest.sourceRoots ? { sourceRoots: target.manifest.sourceRoots } : {}),
        ...(target?.manifest.runtime.envFile ? { envFile: target.manifest.runtime.envFile } : {}),
        ...(vaultedEnv ? { envOverrides: vaultedEnv.envMap } : {}),
      });

      let reachablePaths = findReachabilityWithEcosystemAliases(
        graph,
        digest.ecosystem,
        digest.package,
        digest.vulnerableSymbols,
        digest.symbolsVerified,
      );
      let directImporters: string[] = [];
      let viaTransitiveImporter = false;

      if (reachablePaths.length === 0 && exposure.lockfilePath) {
        try {
          const lockfileGraph = readLockfileGraph(targetRoot, exposure.lockfilePath);
          directImporters = traceDirectImporters(lockfileGraph, digest.package);
          if (directImporters.length > 0) {
            const seen = new Set<string>();
            const transitivePaths: ReachablePath[] = [];
            for (const importer of directImporters) {
              for (const p of findReachabilityWithEcosystemAliases(
                graph,
                digest.ecosystem,
                importer,
                [],
                false,
              )) {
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
          }
        } catch {
          // Lockfile unreadable or unsupported for transitive tracing: keep direct result.
        }
      }

      const businessFunctions = deriveBusinessFunctions(reachablePaths);

      const updatedExposure = exposureReportSchema.parse({
        ...exposure,
        reachablePaths,
        businessFunctions,
      });
      await incidents.patchDetail(ctx, incident.id, {
        exposure: updatedExposure,
        reachability: reachablePaths,
      });
      await incidents.emitEvent(ctx, incident.id, 'REACHABILITY_ASSESSED', {
        pathCount: reachablePaths.length,
        symbolsVerified: digest.symbolsVerified,
        matchMode: viaTransitiveImporter
          ? 'transitive_importer'
          : digest.symbolsVerified
            ? 'verified_symbols'
            : 'any_package_call',
        ...(viaTransitiveImporter ? { directImporters } : {}),
        exposure: updatedExposure,
      });

      if (reachablePaths.length === 0) {
        return {
          kind: 'terminal',
          status: 'not_reachable',
          reason: `No entrypoint reaches ${digest.package}${
            digest.symbolsVerified ? ` symbols [${digest.vulnerableSymbols.join(', ')}]` : ''
          }`,
        };
      }
      return { kind: 'continue' };
    },
  };
}
