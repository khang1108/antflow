import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { findingFeedback } from '../../db/schema';
import { findingFeedbackVerdictSchema, type FindingFeedbackRecord, type FindingFeedbackVerdict } from './findingFeedback.schemas';

export interface FindingFeedbackRepository {
  append(input: {
    orgId: string;
    incidentId: string;
    verdict: FindingFeedbackVerdict;
    note: string | null;
    duplicateOfIncidentId: string | null;
    actorId: string;
    nowIso: string;
  }): Promise<FindingFeedbackRecord>;
  listByIncident(orgId: string, incidentId: string): Promise<FindingFeedbackRecord[]>;
}

export function createFindingFeedbackRepository(client: DatabaseClient): FindingFeedbackRepository {
  return {
    async append(input) {
      const record: FindingFeedbackRecord = {
        id: `ffb_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
        incidentId: input.incidentId,
        verdict: input.verdict,
        note: input.note,
        duplicateOfIncidentId: input.duplicateOfIncidentId,
        actorId: input.actorId,
        createdAt: input.nowIso,
      };
      await client.db.insert(findingFeedback).values({ ...record, orgId: input.orgId });
      return record;
    },

    async listByIncident(orgId, incidentId) {
      const rows = await client.db
        .select()
        .from(findingFeedback)
        .where(and(eq(findingFeedback.orgId, orgId), eq(findingFeedback.incidentId, incidentId)))
        .orderBy(asc(findingFeedback.createdAt))
        .all();
      return rows.map((row) => ({
        id: row.id,
        incidentId: row.incidentId,
        verdict: findingFeedbackVerdictSchema.parse(row.verdict),
        note: row.note,
        duplicateOfIncidentId: row.duplicateOfIncidentId,
        actorId: row.actorId,
        createdAt: row.createdAt,
      }));
    },
  };
}
