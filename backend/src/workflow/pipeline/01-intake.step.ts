import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors';
import type { Clock } from '../../core/security/ports';
import type { IncidentPipelineStep } from './incidentPipeline';
import type { AuditRepository } from '../../core/audit/auditRepository';
import type { CapabilityGrantRepository } from '../../platform/workers/capabilityGrant.repository';
import type { SecurityAdvisoriesRepository } from '../signals/intel/advisories.repository';
import type { WorkerService } from '../../platform/workers/workers.service';
import { advisoryDigestSchema } from '../../contracts/incident';
import { enforceWorkerGate } from '../../platform/workers/iamGate';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { bestEffortCostTelemetry, type CostTelemetry } from '../../integrations/llm/costRecorder';
import type { WorkerModelResolver } from '../../integrations/llm/modelRegistry';
import { ensureCoreWorker } from '../../platform/workers/coreWorkers';
import { parseOsvAdvisory } from '../signals/intel/osv';
import { verifyPackageSymbols } from '../signals/intel/symbolVerifier';
import {
  deterministicThreatIntelFallback,
  runThreatIntel,
  type ThreatIntelFields,
} from '../../workforce/roles/threat-intel-analyst/threatIntel';

import { resolveExploitSubject, subjectLabel, subjectReachablePaths } from '../../workforce/harness/exploitSubject';

export interface IntakeStepDeps {
  advisories: SecurityAdvisoriesRepository;
  workers: WorkerService;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  fixturesRoot: string;
  /** Root of per-finding worktrees; core workers' workspace grants are limited to it. */
  worktreesRoot: string;
  /** The analyst's model + effort from the admin-curated catalog. */
  resolveWorkerModel: WorkerModelResolver;
  /** Optional LLM & sandbox telemetry recorder (T9). */
  costRecorder?: CostTelemetry;
}

/**
 * Pipeline step "intake": received -> triaging, then builds the AdvisoryDigest.
 * Deterministic fields come from OSV; the LLM only proposes symbols/class/summary, and
 * proposed symbols are statically verified against the installed package.
 */
export function createIntakeStep(deps: IntakeStepDeps): IncidentPipelineStep {
  return {
    name: 'intake',
    appliesTo: ['received', 'triaging'],
    async run({ ctx, incident, incidents }) {
      if (incident.source !== 'cve') {
        // Audit / runtime incidents bring a hypothesis instead of an advisory: no OSV digest and no
        // package reachability. Validate it (paths stay inside the target), record its entry points
        // as the reachable paths, and hand over to the exploit step.
        const subject = resolveExploitSubject(incident);
        if (incident.status === 'received') {
          await incidents.patchDetail(ctx, incident.id, { reachability: subjectReachablePaths(subject) });
          await incidents.transition(ctx, incident.id, 'triaging', {
            reason: `Triaging ${incident.source} hypothesis ${subjectLabel(subject)}`.slice(0, 1000),
          });
        }
        return { kind: 'continue' };
      }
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

      // The advisory is read by the Threat Intel Analyst, so the IAM gate checks that worker's
      // grants — not the incident's assignee (the Arbiter), which holds no intel grant.
      let fields: ThreatIntelFields = deterministicThreatIntelFallback(core);
      let intelMode: 'llm' | 'fallback_no_grant' = 'llm';

      const analyst = await ensureCoreWorker(
        deps.workers,
        ctx,
        'threat-intel-analyst',
        incident.accountableHumanId,
        { workspaceRoot: deps.worktreesRoot },
      );
      const analystId: string = analyst.id;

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
          {
            actionScope: 'intel:advisory:read',
            resourceScope: 'intel:advisory:osv',
            targetType: 'security_advisory',
            targetId: core.advisoryId,
          },
        );
      } catch (error) {
        // A suspended analyst or a missing/denied grant means "no LLM", never "skip triage" —
        // this is the one intentional intel degradation, not an error being hidden.
        if (!(error instanceof ForbiddenError || error instanceof ConflictError)) throw error;
        intelMode = 'fallback_no_grant';
      }

      if (intelMode === 'llm') {
        const resolved = await deps.resolveWorkerModel(ctx.orgId, analyst.runtimeBindingRef);
        let usage: { inputTokens: number; outputTokens: number } | undefined;
        const telemetry = bestEffortCostTelemetry(deps.costRecorder);
        await telemetry?.emitThinking(ctx, {
          incidentId: incident.id,
          phase: 'started',
          role: 'threat-intel-analyst',
          workerId: analyst.id,
          modelId: resolved.modelId,
        });
        try {
          fields = await runThreatIntel(resolved.model, core, {
            callSettings: resolved.callSettings,
            onUsage: async (u) => {
              usage = {
                inputTokens: (usage?.inputTokens ?? 0) + u.inputTokens,
                outputTokens: (usage?.outputTokens ?? 0) + u.outputTokens,
              };
              await telemetry?.recordLlmUsage(ctx, {
                incidentId: incident.id,
                role: 'threat-intel-analyst',
                modelId: resolved.modelId,
                inputTokens: u.inputTokens,
                outputTokens: u.outputTokens,
              });
            },
          });
        } finally {
          await telemetry?.emitThinking(ctx, {
            incidentId: incident.id,
            phase: 'finished',
            role: 'threat-intel-analyst',
            workerId: analyst.id,
            modelId: resolved.modelId,
            inputTokens: usage?.inputTokens,
            outputTokens: usage?.outputTokens,
          });
        }
      }

      const targetRoot = resolveContainedPath(deps.fixturesRoot, incident.targetId, {
        mustExist: true,
        allowRoot: false,
      });
      // Digest the package the exposure check actually matched (an advisory can cover several).
      const matchedName = incident.detail.exposure?.package ?? core.package;
      const matched = core.affectedPackages.find((entry) => entry.package === matchedName);
      if (!matched) {
        throw new NotFoundError(`Advisory ${core.advisoryId} does not cover package '${matchedName}'`);
      }
      const symbols = verifyPackageSymbols(
        targetRoot,
        matched.package,
        fields.vulnerableSymbols,
        `${core.summary}\n${core.details}`,
      );
      // Any symbol that fails verification makes the whole list suspect: reachability then runs
      // in conservative mode (every import of the package counts) instead of trusting a subset.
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

      await deps.advisories.setDigest(ctx.orgId, core.advisoryId, digest);
      await incidents.patchDetail(ctx, incident.id, { digest });
      await incidents.emitEvent(ctx, incident.id, 'NODE_COMPLETED', {
        step: 'intake',
        workerId: analystId,
        intelMode,
        symbolsVerified,
        unverifiedSymbols: symbols.unverified.length,
      });
      return { kind: 'continue' };
    },
  };
}
