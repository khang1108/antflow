import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq, max } from 'drizzle-orm';
import { z } from 'zod';
import type { DatabaseClient } from '../../../db/client';
import { judgeRequests, judgeSessions } from '../../../db/schema';
import {
  candidateVerdictSchema,
  impactFactsSchema,
  patchVerdictSchema,
  judgePurposeSchema,
  judgeRequestPurposeSchema,
  type JudgePurpose,
  type JudgeRequestPurpose,
  type JudgeRequestRecord,
  type JudgeSessionRecord,
  type JudgeVerdict,
} from '../../../contracts/judge';
import { entryExposureSchema } from '../../../contracts/system';

/**
 * Design §14.7 / §14.11 invariant 5: every request a judge sends is recorded here by the harness
 * (request, response, member, time; redacted), under an id the judge can cite. The judge has no
 * tool that writes or edits this record.
 */

const MAX_REASONING_CHARS = 4_000;
const MAX_TRANSCRIPT_CHARS = 60_000;

export function newJudgeRequestId(): string {
  return `jr_${randomBytes(8).toString('hex')}`;
}

export interface NewJudgeSession {
  orgId: string;
  purpose: JudgePurpose;
  systemId: string;
  campaignId?: string | null;
  candidateId?: string | null;
  incidentId?: string | null;
  findingId?: string | null;
  startedAt: string;
}

export interface FinishJudgeSession {
  verdict: JudgeVerdict;
  verdictDowngraded: boolean;
  reasoning: string;
  citedRequestIds: readonly string[];
  facts: JudgeSessionRecord['facts'];
  modelId: string | null;
  transcript: unknown;
  finishedAt: string;
}

export interface JudgeEvidenceRepository {
  startSession(input: NewJudgeSession): Promise<string>;
  recordRequest(input: Omit<JudgeRequestRecord, 'seq'> & { orgId: string }): Promise<void>;
  finishSession(orgId: string, sessionId: string, input: FinishJudgeSession): Promise<void>;
  getSession(orgId: string, sessionId: string): Promise<JudgeSessionRecord | null>;
  listRequests(orgId: string, sessionId: string): Promise<JudgeRequestRecord[]>;
  listSessionsByCandidate(orgId: string, candidateId: string): Promise<JudgeSessionRecord[]>;
  listSessionsByIncident(orgId: string, incidentId: string): Promise<JudgeSessionRecord[]>;
}

type SessionRow = typeof judgeSessions.$inferSelect;

const storedVerdictSchema = z.union([candidateVerdictSchema, patchVerdictSchema]);
const storedCitationsSchema = z.array(z.string().min(1).max(40)).max(200);
const storedFactsSchema = impactFactsSchema.extend({ entryExposure: entryExposureSchema.optional() });

/** DB JSON is a boundary too: malformed text reads as `undefined`, never throws. */
function parseJson(text: string | null): unknown {
  if (text === null) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Row -> record, every stored value re-validated. A row that fails validation reads fail-closed:
 * no verdict, no citations, no facts. A positive verdict therefore never survives a corrupt row.
 */
function toSession(row: SessionRow): JudgeSessionRecord {
  const verdict = row.verdict === null ? null : storedVerdictSchema.safeParse(row.verdict);
  const citations = storedCitationsSchema.safeParse(parseJson(row.citedRequestIdsJson));
  const facts = row.factsJson === null ? null : storedFactsSchema.safeParse(parseJson(row.factsJson));
  return {
    id: row.id,
    orgId: row.orgId,
    campaignId: row.campaignId,
    candidateId: row.candidateId,
    incidentId: row.incidentId,
    findingId: row.findingId,
    purpose: judgePurposeSchema.parse(row.purpose),
    systemId: row.systemId,
    verdict: verdict?.success ? verdict.data : null,
    verdictDowngraded: row.verdictDowngraded,
    reasoning: row.reasoning,
    citedRequestIds: citations.success ? citations.data : [],
    facts: facts?.success ? facts.data : null,
    modelId: row.modelId,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

export function createJudgeEvidenceRepository(client: DatabaseClient): JudgeEvidenceRepository {
  const seqBySession = new Map<string, number>();
  return {
    async startSession(input) {
      const id = `js_${randomBytes(8).toString('hex')}`;
      await client.db.insert(judgeSessions).values({
        id,
        orgId: input.orgId,
        campaignId: input.campaignId ?? null,
        candidateId: input.candidateId ?? null,
        incidentId: input.incidentId ?? null,
        findingId: input.findingId ?? null,
        purpose: input.purpose,
        systemId: input.systemId,
        startedAt: input.startedAt,
      });
      return id;
    },
    async recordRequest(input) {
      // Continues from the stored maximum, so a restarted process never reuses a sequence number.
      const last =
        seqBySession.get(input.sessionId) ??
        (
          await client.db
            .select({ value: max(judgeRequests.seq) })
            .from(judgeRequests)
            .where(and(eq(judgeRequests.orgId, input.orgId), eq(judgeRequests.sessionId, input.sessionId)))
            .get()
        )?.value ??
        0;
      const seq = last + 1;
      seqBySession.set(input.sessionId, seq);
      await client.db.insert(judgeRequests).values({
        id: input.id,
        orgId: input.orgId,
        sessionId: input.sessionId,
        seq,
        serviceId: input.serviceId,
        purpose: judgeRequestPurposeSchema.parse(input.purpose),
        requestJson: JSON.stringify(input.request),
        responseJson: JSON.stringify(input.response),
        recordedAt: input.recordedAt,
      });
    },
    async finishSession(orgId, sessionId, input) {
      seqBySession.delete(sessionId);
      await client.db
        .update(judgeSessions)
        .set({
          verdict: input.verdict,
          verdictDowngraded: input.verdictDowngraded,
          reasoning: input.reasoning.slice(0, MAX_REASONING_CHARS),
          citedRequestIdsJson: JSON.stringify([...input.citedRequestIds]),
          factsJson: input.facts ? JSON.stringify(input.facts) : null,
          modelId: input.modelId,
          transcriptJson: JSON.stringify(input.transcript ?? null).slice(0, MAX_TRANSCRIPT_CHARS),
          finishedAt: input.finishedAt,
        })
        .where(and(eq(judgeSessions.orgId, orgId), eq(judgeSessions.id, sessionId)));
    },
    async getSession(orgId, sessionId) {
      const row = await client.db
        .select()
        .from(judgeSessions)
        .where(and(eq(judgeSessions.orgId, orgId), eq(judgeSessions.id, sessionId)))
        .get();
      return row ? toSession(row) : null;
    },
    async listRequests(orgId, sessionId) {
      const rows = await client.db
        .select()
        .from(judgeRequests)
        .where(and(eq(judgeRequests.orgId, orgId), eq(judgeRequests.sessionId, sessionId)))
        .orderBy(asc(judgeRequests.seq))
        .all();
      return rows.map((row) => ({
        id: row.id,
        sessionId: row.sessionId,
        seq: row.seq,
        serviceId: row.serviceId,
        purpose: judgeRequestPurposeSchema.parse(row.purpose),
        // Opaque, redacted payloads: validated as JSON only; a corrupt one reads as null.
        request: parseJson(row.requestJson) ?? null,
        response: parseJson(row.responseJson) ?? null,
        recordedAt: row.recordedAt,
      }));
    },
    async listSessionsByCandidate(orgId, candidateId) {
      const rows = await client.db
        .select()
        .from(judgeSessions)
        .where(and(eq(judgeSessions.orgId, orgId), eq(judgeSessions.candidateId, candidateId)))
        .orderBy(desc(judgeSessions.startedAt))
        .all();
      return rows.map(toSession);
    },
    async listSessionsByIncident(orgId, incidentId) {
      const rows = await client.db
        .select()
        .from(judgeSessions)
        .where(and(eq(judgeSessions.orgId, orgId), eq(judgeSessions.incidentId, incidentId)))
        .orderBy(desc(judgeSessions.startedAt))
        .all();
      return rows.map(toSession);
    },
  };
}
