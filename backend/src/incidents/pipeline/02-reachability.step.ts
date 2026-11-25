import { ValidationError } from '../../core/errors';
import type { IncidentPipelineStep } from './incidentPipeline';
import { exposureReportSchema } from '../../engine/contracts/incident';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { deriveBusinessFunctions, findDependencyReachability } from '../../engine/code-graph/dependencyReachability';
import { buildSecurityCodeGraph } from '../../engine/code-graph/index';

export interface ReachabilityStepDeps {
  fixturesRoot: string;
}

/**
 * Pipeline step "reachability": builds the target's code graph and looks for entrypoint
 * paths that reach a call of the vulnerable package symbols. No path means the advisory
 * cannot be triggered from outside, so the incident closes as `not_reachable`.
 * Otherwise the incident stays in `triaging` for the exploit stage.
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

      const targetRoot = resolveContainedPath(deps.fixturesRoot, incident.targetId, {
        mustExist: true,
        allowRoot: false,
      });
      const graph = buildSecurityCodeGraph({
        workspaceRoot: targetRoot,
        targetId: incident.targetId,
        auditScope: 'full_service',
      });

      const reachablePaths = findDependencyReachability(graph, {
        package: digest.package,
        symbols: digest.vulnerableSymbols,
        symbolsVerified: digest.symbolsVerified,
      });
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
        matchMode: digest.symbolsVerified ? 'verified_symbols' : 'any_package_call',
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
