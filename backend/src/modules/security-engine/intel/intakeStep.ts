import { ForbiddenError, NotFoundError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import type { IncidentPipelineStep } from '../../../jobs/incidentPipeline';
import type { AuditRepository } from '../../../repositories/auditRepository';
import type { AssignmentRepository } from '../../../repositories/assignmentRepository';
import type { CapabilityGrantRepository } from '../../../repositories/capabilityGrantRepository';
import type { SecurityAdvisoriesRepository } from '../../incidents/securityAdvisories.repository';
import { advisoryDigestSchema } from '../contracts/incident';
import { enforceWorkerGate } from '../guardrails/iamGate';
import { resolveContainedPath } from '../guardrails/pathContainment';
import type { ModelRegistry } from '../llm/modelRegistry';
import { parseOsvAdvisory } from './osv';
import { verifyPackageSymbols } from './symbolVerifier';
import {
  deterministicThreatIntelFallback,
  runThreatIntel,
  type ThreatIntelFields,
} from './threatIntel';

export interface IntakeStepDeps {
  advisories: SecurityAdvisoriesRepository;
  assignments: AssignmentRepository;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  fixturesRoot: string;
  models?: ModelRegistry;
}

/**
 * Pipeline step "intake": received -> triaging, then builds the AdvisoryDigest.
 * Deterministic fields come from OSV; the LLM only proposes symbols/class/summary, and
 * proposed symbols are statically verified against the installed package.
 */
export function createIntakeStep(deps: IntakeStepDeps): IncidentPipelineStep {
  return {
    name: 'intake',
    async run({ ctx, incident, incidents }) {
      if (!incident.advisoryId) {
        return { kind: 'terminal', status: 'failed', reason: 'CVE incident has no advisoryId' };
      }
      const advisory = await deps.advisories.getByAdvisoryId(ctx.orgId, incident.advisoryId);
      if (!advisory) throw new NotFoundError(`Advisory ${incident.advisoryId} not found`);
      const core = parseOsvAdvisory(JSON.parse(advisory.rawPayloadJson) as unknown);

      if (incident.status === 'received') {
        await incidents.transition(ctx, incident.id, 'triaging', {
          reason: `Triaging advisory ${core.advisoryId}`,
        });
      }

      const assignment = await deps.assignments.getById(ctx.orgId, incident.assignmentId);
      if (!assignment) throw new NotFoundError(`Assignment ${incident.assignmentId} not found`);

      let fields: ThreatIntelFields = deterministicThreatIntelFallback(core);
      let intelMode: 'llm' | 'fallback_no_grant' | 'fallback_llm_unavailable' = 'llm';
      try {
        await enforceWorkerGate(
          {
            orgId: ctx.orgId,
            workerId: assignment.workerId,
            correlationId: ctx.correlationId,
            capabilityGrantRepository: deps.capabilityGrantRepository,
            auditRepository: deps.auditRepository,
            clock: deps.clock,
          },
          {
            actionScope: 'intel:advisory:read',
            resourceScope: 'intel:advisory:osv',
            targetType: 'security_advisory',
            targetId: core.advisoryId,
          },
        );
        if (!deps.models) throw new Error('model registry not configured');
        fields = await runThreatIntel(deps.models.getModel('fast'), core);
      } catch (error) {
        intelMode = error instanceof ForbiddenError ? 'fallback_no_grant' : 'fallback_llm_unavailable';
      }

      const targetRoot = resolveContainedPath(deps.fixturesRoot, incident.targetId, {
        mustExist: true,
        allowRoot: false,
      });
      const symbols = verifyPackageSymbols(targetRoot, core.package, fields.vulnerableSymbols);
      const symbolsVerified = symbols.verified.length > 0;

      const digest = advisoryDigestSchema.parse({
        advisoryId: core.advisoryId,
        aliases: core.aliases,
        ecosystem: core.ecosystem,
        package: core.package,
        affectedRanges: core.affectedRanges,
        fixedVersions: core.fixedVersions,
        vulnerableSymbols: symbols.verified,
        symbolsVerified,
        vulnClass: fields.vulnClass,
        severity: core.severity,
        ...(core.cvss !== undefined ? { cvss: core.cvss } : {}),
        publishedAt: core.publishedAt,
        summary: fields.summary,
      });

      await deps.advisories.setDigest(ctx.orgId, core.advisoryId, digest);
      await incidents.patchDetail(ctx, incident.id, { digest });
      await incidents.emitEvent(ctx, incident.id, 'NODE_COMPLETED', {
        step: 'intake',
        intelMode,
        symbolsVerified,
        unverifiedSymbols: symbols.unverified.length,
      });
      return { kind: 'continue' };
    },
  };
}
