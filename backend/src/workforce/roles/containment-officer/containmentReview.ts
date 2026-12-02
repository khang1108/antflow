import { and, between, desc, eq, isNotNull, isNull, or } from 'drizzle-orm';
import type { AuditRepository } from '../../../core/auditRepository';
import type { RequestContext } from '../../../core/context';
import type { Clock } from '../../../core/security/ports';
import type { DatabaseClient } from '../../../db/client';
import { trafficEvents } from '../../../db/schema';
import type { ContainmentAction, ContainmentReview } from '../../../contracts/incident';
import { encodeUntrustedData } from '../../../engine/guardrails/dataBoundary';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { runWorkerLoop } from '../../harness/agentHarness';
import { bestEffortCostTelemetry, type CostTelemetry } from '../../../integrations/llm/costRecorder';
import { huntStoredEvents } from '../../../workflow/signals/runtime/hunt';
import { agentRefOf, type AgentModelResolver } from '../../../platform/agents/agentSettings.service';
import { actorOf, assertToolsAllowlisted, enforceAgentScope } from '../../harness/agentPermissions';
import { requireAgent } from '../../harness/definitions/agents';
import { renderAgentSkills } from '../../harness/definitions/skills';
import type { ContainmentRepository } from '../../../shield/containment/containment.repository';

/** Recent legitimate requests replayed per review. */
export const REVIEW_SAMPLE_SIZE = 500;
const RATIONALE_MAX_CHARS = 1200;
const RATIONALE_TIMEOUT_MS = 45_000;

/** The reviewing agent; its markdown body is the system prompt. */
export const CONTAINMENT_REVIEW_AGENT = 'containment-reviewer';

/** The reviewer's model-facing side, checked and audited under its own agent identity. Swappable in tests. */
export interface ContainmentOfficerPort {
  /** Checks and audits the review action; returns the reviewing agent's name. Throws when refused. */
  authorize(ctx: RequestContext, action: ContainmentAction): Promise<string>;
  /** One short call. Throws on any model failure (or when the agent is switched off). */
  explain(ctx: RequestContext, action: ContainmentAction, data: string): Promise<string>;
}

export interface ContainmentReviewerDeps {
  dbClient: DatabaseClient;
  repo: Pick<ContainmentRepository, 'setReview'>;
  officer: ContainmentOfficerPort;
  clock: Clock;
  onError?: (scope: string, summary: string) => void;
}

/**
 * Containment review (spec D5), by the containment-reviewer agent: replays the rule over the last N legitimate stored requests
 * (`demo_actor = 'legit'`, or unlabeled 2xx) with the gateway's own matcher, then asks for a short
 * rationale. The review is attached beside the action; rule, status and approval never change.
 */
export function createContainmentReviewer(deps: ContainmentReviewerDeps) {
  const redactor = createSecretRedactor();

  async function sampleLegit(orgId: string, targetId: string) {
    return deps.dbClient.db
      .select({
        method: trafficEvents.method,
        path: trafficEvents.path,
        occurredAt: trafficEvents.occurredAt,
        requestExcerpt: trafficEvents.requestExcerpt,
      })
      .from(trafficEvents)
      .where(
        and(
          eq(trafficEvents.orgId, orgId),
          eq(trafficEvents.targetId, targetId),
          isNotNull(trafficEvents.requestExcerpt),
          isNull(trafficEvents.blockedByRuleId),
          or(
            eq(trafficEvents.demoActor, 'legit'),
            and(isNull(trafficEvents.demoActor), between(trafficEvents.status, 200, 299)),
          ),
        ),
      )
      .orderBy(desc(trafficEvents.occurredAt))
      .limit(REVIEW_SAMPLE_SIZE);
  }

  return {
    async reviewContainment(ctx: RequestContext, action: ContainmentAction): Promise<ContainmentReview> {
      const sample = await sampleLegit(ctx.orgId, action.targetId);
      const replay = huntStoredEvents(action.rule, sample);
      const sampled = replay.scannedCount;
      const falsePositiveRate = sampled === 0 ? 0 : replay.matchCount / sampled;

      let rationale: string | null = null;
      let reviewedBy: string | null = null;
      try {
        reviewedBy = await deps.officer.authorize(ctx, action);
        const data = encodeUntrustedData('containment_data', {
          rule: action.rule,
          expiresAt: action.expiresAt,
          falsePositiveReplay: { sampledLegitRequests: sampled, matchedLegitRequests: replay.matchCount, falsePositiveRate },
        });
        const text = (await deps.officer.explain(ctx, action, data)).trim();
        rationale = text ? redactor.redact(text).slice(0, RATIONALE_MAX_CHARS) : null;
      } catch (error) {
        // Refused or switched-off reviewer, no model or a timeout: the deterministic numbers still stand.
        deps.onError?.('containment.review', error instanceof Error ? error.name : 'review failed');
      }

      const review: ContainmentReview = {
        falsePositiveRate,
        sampledLegitRequests: sampled,
        matchedLegitRequests: replay.matchCount,
        rationale,
        reviewedBy,
        reviewedAt: deps.clock.now().toISOString(),
      };
      await deps.repo.setReview(ctx.orgId, action.id, review);
      return review;
    },
  };
}

export type ContainmentReviewer = ReturnType<typeof createContainmentReviewer>;

export interface ContainmentOfficerDeps {
  auditRepository: AuditRepository;
  resolveAgentModel: AgentModelResolver;
  costRecorder?: CostTelemetry;
}

export function createContainmentOfficerPort(deps: ContainmentOfficerDeps): ContainmentOfficerPort {
  const redactor = createSecretRedactor();
  const telemetry = bestEffortCostTelemetry(deps.costRecorder);
  return {
    async authorize(ctx, action) {
      const agent = requireAgent(CONTAINMENT_REVIEW_AGENT, 'review');
      await enforceAgentScope(
        { orgId: ctx.orgId, correlationId: ctx.correlationId, auditRepository: deps.auditRepository },
        actorOf(agent),
        { actionScope: 'containment:action:propose', targetType: 'containment_action', targetId: action.id },
      );
      return agent.frontmatter.name;
    },
    async explain(ctx, action, data) {
      const agent = requireAgent(CONTAINMENT_REVIEW_AGENT, 'review');
      assertToolsAllowlisted(agent, []);
      const resolved = await deps.resolveAgentModel(ctx.orgId, agentRefOf(agent));
      let totalInputTokens = 0;
      let totalOutputTokens = 0;
      await telemetry?.emitThinking(ctx, {
        incidentId: action.incidentId,
        phase: 'started',
        role: CONTAINMENT_REVIEW_AGENT,
        modelId: resolved.modelId,
      });
      try {
        const loopResult = await runWorkerLoop({
          model: resolved.model,
          callSettings: resolved.callSettings,
          instructions: `${agent.systemPrompt}${await renderAgentSkills(agent.frontmatter.skills)}`,
          prompt: `${data}\nWrite the rationale now.`,
          tools: {},
          fsm: {
            initialPhase: 'EXPLAIN',
            phases: {
              EXPLAIN: { allowedTools: [] },
            },
            terminalTools: [],
            submitRunwaySteps: 0,
          },
          maxSteps: agent.frontmatter.max_steps,
          timeoutMs: RATIONALE_TIMEOUT_MS,
          redactor,
          includeAuthorizedSecurityFraming: true,
          onStepUsage: async ({ inputTokens, outputTokens }) => {
            totalInputTokens += inputTokens;
            totalOutputTokens += outputTokens;
            await telemetry?.recordLlmUsage(ctx, {
              incidentId: action.incidentId,
              role: CONTAINMENT_REVIEW_AGENT,
              modelId: resolved.modelId,
              inputTokens,
              outputTokens,
            });
          },
        });
        return loopResult.text;
      } finally {
        await telemetry?.emitThinking(ctx, {
          incidentId: action.incidentId,
          phase: 'finished',
          role: CONTAINMENT_REVIEW_AGENT,
          modelId: resolved.modelId,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
        });
      }
    },
  };
}
