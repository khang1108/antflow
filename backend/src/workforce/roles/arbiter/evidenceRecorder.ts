import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { judgeRequests, judgeSessions } from '../../../db/schema';
import {
  impactFactsSchema,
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

function toSession(row: SessionRow): JudgeSessionRecord {
  const facts = row.factsJson
    ? impactFactsSchema.extend({ entryExposure: entryExposureSchema.optional() }).safeParse(JSON.parse(row.factsJson))
    : null;
  return {
    id: row.id,
    orgId: row.orgId,
    campaignId: row.campaignId,
    candidateId: row.candidateId,
    incidentId: row.incidentId,
    findingId: row.findingId,
    purpose: judgePurposeSchema.parse(row.purpose),
    systemId: row.systemId,
    verdict: (row.verdict as JudgeVerdict | null) ?? null,
    verdictDowngraded: row.verdictDowngraded,
    reasoning: row.reasoning,
    citedRequestIds: JSON.parse(row.citedRequestIdsJson) as string[],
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
      const seq = (seqBySession.get(input.sessionId) ?? 0) + 1;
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
        request: JSON.parse(row.requestJson) as unknown,
        response: JSON.parse(row.responseJson) as unknown,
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

export interface RecordedRequestRef {
  id: string;
  purpose: JudgeRequestPurpose;
}

export type BoundaryResult = { verdict: JudgeVerdict; downgraded: boolean; reason?: string };

/**
 * The one code boundary (§7): a positive verdict (`confirmed`, or `fixed` for a patch) stands only
 * if it cites at least one recorded PoC replay and at least one recorded control request from THIS
 * session. Any citation this session did not record (another session's id, an invented one) or a
 * missing kind turns it into `needs_more_evidence`. Negative verdicts are never upgraded.
 */
export function enforceVerdictBoundary(
  verdict: JudgeVerdict,
  cited: readonly string[],
  recorded: readonly RecordedRequestRef[],
): BoundaryResult {
  if (verdict !== 'confirmed' && verdict !== 'fixed') return { verdict, downgraded: false };
  const byId = new Map(recorded.map((r) => [r.id, r.purpose]));
  const unknown = cited.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    return { verdict: 'needs_more_evidence', downgraded: true, reason: `cites request(s) this session did not record: ${unknown.slice(0, 5).join(', ')}` };
  }
  const purposes = new Set(cited.map((id) => byId.get(id)));
  if (!purposes.has('poc_replay')) {
    return { verdict: 'needs_more_evidence', downgraded: true, reason: 'cites no recorded PoC replay' };
  }
  if (!purposes.has('control')) {
    return { verdict: 'needs_more_evidence', downgraded: true, reason: 'cites no recorded control request' };
  }
  return { verdict, downgraded: false };
}
