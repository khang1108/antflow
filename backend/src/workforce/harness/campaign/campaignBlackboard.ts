import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { campaignEvents } from '../../../db/schema';
import type { RequestContext } from '../../../core/context';
import { NotFoundError } from '../../../core/context';
import {
  blackboardEntrySchema,
  findingCandidateSchema,
  type BlackboardEntry,
  type FindingCandidate,
  type FindingCandidateStatus,
} from '../../../contracts/campaign';
import { principalRecipeSchema, type PrincipalRecipe } from '../../../contracts/principalRecipe';

/**
 * Generalizes `incidentBlackboard.ts`'s per-incident shape to a campaign-scoped, append-only
 * event log (§3.1): blackboard notes/hypotheses/probe results are appended and never mutated;
 * a finding candidate's lifecycle is two events (`candidate_submitted` then `candidate_resolved`)
 * replayed into its current state rather than an in-place update.
 */

const BLACKBOARD_ENTRY_KINDS = new Set(['note', 'hypothesis', 'probe_result', 'hint', 'escalation', 'human_hint']);
const CANDIDATE_SUBMITTED_KIND = 'candidate_submitted';
const CANDIDATE_RESOLVED_KIND = 'candidate_resolved';
const PRINCIPAL_REGISTERED_KIND = 'principal_registered';

export interface AppendBlackboardEntryInput {
  campaignId: string;
  authorAgent: string;
  kind: BlackboardEntry['kind'];
  body: string;
  relatedPlaybookId?: string | null;
}

export interface SubmitFindingCandidateInput {
  campaignId: string;
  playbookId: string;
  submittedByAgent: string;
  title: string;
  vulnClass: string;
  severity: FindingCandidate['severity'];
  exploit: FindingCandidate['exploit'];
  oracle: FindingCandidate['oracle'];
  controls: FindingCandidate['controls'];
  ownerPrincipal?: string | null;
  entryService?: string | null;
  confidence?: FindingCandidate['confidence'];
}

export interface ResolveFindingCandidateInput {
  candidateId: string;
  campaignId: string;
  status: Exclude<FindingCandidateStatus, 'submitted'>;
  rejectionReason?: string | null;
  incidentId?: string | null;
}

export interface CampaignBlackboardRepository {
  appendEntry(ctx: RequestContext, input: AppendBlackboardEntryInput): Promise<BlackboardEntry>;
  listEntries(orgId: string, campaignId: string): Promise<BlackboardEntry[]>;
  submitCandidate(ctx: RequestContext, input: SubmitFindingCandidateInput): Promise<FindingCandidate>;
  resolveCandidate(ctx: RequestContext, input: ResolveFindingCandidateInput): Promise<FindingCandidate>;
  listCandidates(orgId: string, campaignId: string): Promise<FindingCandidate[]>;
  /** Stores a verified principal recipe (no secret values: env var names and templates only). */
  registerPrincipalRecipe(ctx: RequestContext, input: { campaignId: string; authorAgent: string; recipe: PrincipalRecipe }): Promise<void>;
  /** Latest recipe per principal name, in first-registration order. */
  listPrincipalRecipes(orgId: string, campaignId: string): Promise<PrincipalRecipe[]>;
}

export function createCampaignBlackboardRepository(client: DatabaseClient): CampaignBlackboardRepository {
  async function insertEvent(
    ctx: RequestContext,
    row: {
      campaignId: string;
      authorAgent: string;
      kind: string;
      relatedPlaybookId: string | null;
      payload: unknown;
    },
  ): Promise<{ id: string; createdAt: string }> {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    await client.db.insert(campaignEvents).values({
      id,
      orgId: ctx.orgId,
      campaignId: row.campaignId,
      authorAgent: row.authorAgent,
      kind: row.kind,
      relatedPlaybookId: row.relatedPlaybookId,
      payloadJson: JSON.stringify(row.payload),
      createdAt,
    });
    return { id, createdAt };
  }

  async function listRows(orgId: string, campaignId: string) {
    return client.db
      .select()
      .from(campaignEvents)
      .where(and(eq(campaignEvents.orgId, orgId), eq(campaignEvents.campaignId, campaignId)))
      .orderBy(asc(campaignEvents.createdAt))
      .all();
  }

  return {
    async appendEntry(ctx, input) {
      const { id, createdAt } = await insertEvent(ctx, {
        campaignId: input.campaignId,
        authorAgent: input.authorAgent,
        kind: input.kind,
        relatedPlaybookId: input.relatedPlaybookId ?? null,
        payload: { body: input.body },
      });
      return blackboardEntrySchema.parse({
        id,
        campaignId: input.campaignId,
        authorAgent: input.authorAgent,
        kind: input.kind,
        body: input.body,
        relatedPlaybookId: input.relatedPlaybookId ?? null,
        createdAt,
      });
    },

    async listEntries(orgId, campaignId) {
      const rows = await listRows(orgId, campaignId);
      return rows
        .filter((row) => BLACKBOARD_ENTRY_KINDS.has(row.kind))
        .map((row) => {
          const payload = JSON.parse(row.payloadJson) as { body: string };
          return blackboardEntrySchema.parse({
            id: row.id,
            campaignId: row.campaignId,
            authorAgent: row.authorAgent,
            kind: row.kind,
            body: payload.body,
            relatedPlaybookId: row.relatedPlaybookId,
            createdAt: row.createdAt,
          });
        });
    },

    async submitCandidate(ctx, input) {
      const { id, createdAt } = await insertEvent(ctx, {
        campaignId: input.campaignId,
        authorAgent: input.submittedByAgent,
        kind: CANDIDATE_SUBMITTED_KIND,
        relatedPlaybookId: input.playbookId,
        payload: input,
      });
      return findingCandidateSchema.parse({
        id,
        campaignId: input.campaignId,
        playbookId: input.playbookId,
        submittedByAgent: input.submittedByAgent,
        title: input.title,
        vulnClass: input.vulnClass,
        severity: input.severity,
        exploit: input.exploit,
        oracle: input.oracle,
        controls: input.controls,
        ownerPrincipal: input.ownerPrincipal ?? null,
        entryService: input.entryService ?? null,
        confidence: input.confidence ?? 'standard',
        status: 'submitted',
        rejectionReason: null,
        incidentId: null,
        submittedAt: createdAt,
        resolvedAt: null,
      });
    },

    async resolveCandidate(ctx, input) {
      const candidates = await this.listCandidates(ctx.orgId, input.campaignId);
      const current = candidates.find((candidate) => candidate.id === input.candidateId);
      if (!current) {
        throw new NotFoundError(`Finding candidate '${input.candidateId}' not found on campaign '${input.campaignId}'`);
      }
      const { createdAt } = await insertEvent(ctx, {
        campaignId: input.campaignId,
        authorAgent: ctx.actorId,
        kind: CANDIDATE_RESOLVED_KIND,
        relatedPlaybookId: current.playbookId,
        payload: {
          candidateId: input.candidateId,
          status: input.status,
          rejectionReason: input.rejectionReason ?? null,
          incidentId: input.incidentId ?? null,
        },
      });
      return findingCandidateSchema.parse({
        ...current,
        status: input.status,
        rejectionReason: input.rejectionReason ?? null,
        incidentId: input.incidentId ?? null,
        resolvedAt: createdAt,
      });
    },

    async registerPrincipalRecipe(ctx, input) {
      await insertEvent(ctx, {
        campaignId: input.campaignId,
        authorAgent: input.authorAgent,
        kind: PRINCIPAL_REGISTERED_KIND,
        relatedPlaybookId: null,
        payload: input.recipe,
      });
    },

    async listPrincipalRecipes(orgId, campaignId) {
      const byName = new Map<string, PrincipalRecipe>();
      for (const row of await listRows(orgId, campaignId)) {
        if (row.kind !== PRINCIPAL_REGISTERED_KIND) continue;
        const parsed = principalRecipeSchema.safeParse(JSON.parse(row.payloadJson));
        if (parsed.success) byName.set(parsed.data.name, parsed.data);
      }
      return [...byName.values()];
    },

    async listCandidates(orgId, campaignId) {
      const rows = await listRows(orgId, campaignId);
      const byId = new Map<string, FindingCandidate>();
      for (const row of rows) {
        if (row.kind === CANDIDATE_SUBMITTED_KIND) {
          const payload = JSON.parse(row.payloadJson) as SubmitFindingCandidateInput;
          byId.set(
            row.id,
            findingCandidateSchema.parse({
              id: row.id,
              campaignId: payload.campaignId,
              playbookId: payload.playbookId,
              submittedByAgent: payload.submittedByAgent,
              title: payload.title,
              vulnClass: payload.vulnClass,
              severity: payload.severity,
              exploit: payload.exploit,
              oracle: payload.oracle,
              controls: payload.controls,
              ownerPrincipal: payload.ownerPrincipal ?? null,
              entryService: payload.entryService ?? null,
              confidence: payload.confidence ?? 'standard',
              status: 'submitted',
              rejectionReason: null,
              incidentId: null,
              submittedAt: row.createdAt,
              resolvedAt: null,
            }),
          );
        } else if (row.kind === CANDIDATE_RESOLVED_KIND) {
          const payload = JSON.parse(row.payloadJson) as {
            candidateId: string;
            status: FindingCandidateStatus;
            rejectionReason: string | null;
            incidentId: string | null;
          };
          const existing = byId.get(payload.candidateId);
          if (existing) {
            byId.set(payload.candidateId, {
              ...existing,
              status: payload.status,
              rejectionReason: payload.rejectionReason,
              incidentId: payload.incidentId,
              resolvedAt: row.createdAt,
            });
          }
        }
      }
      return Array.from(byId.values());
    },
  };
}
