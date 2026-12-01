import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, gt } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import {
  engagementRounds,
  runtimeEvents,
  securityFindings,
  securityIncidents,
  trustReports,
  workArtifacts,
  workSessions,
} from '../../db/schema';
import { ConflictError, NotFoundError, type RequestContext } from '../../core/context';
import type {
  AdvisoryDigest,
  AuditHypothesis,
  AdvisorySeverity,
  ContainmentMode,
  EngagementRoundStatus,
  ExposureReport,
  FinalVerification,
  FindingStatus,
  FrozenImpactOracle,
  WinningExploit,
  IncidentSource,
  IncidentStatus,
  PublishMode,
  ReachablePath,
  RemediationPlan,
  TrustReport,
  VulnClass,
} from '../../contracts/incident';
import { trustReportSchema } from '../../contracts/incident';
import type { EntryExposure } from '../../contracts/system';
import type { SecurityEventType } from '../../contracts/types';

export interface IncidentDetailMetadata {
  digest?: AdvisoryDigest | null;
  /** Audit / runtime incidents: the hypothesis that replaces the advisory digest. */
  hypothesis?: AuditHypothesis | null;
  exposure?: ExposureReport | null;
  reachability?: ReachablePath[];
  oracles?: FrozenImpactOracle[];
  winningExploits?: WinningExploit[];
  tt77SeverityRef?: string | null;
  /** Set when a red-team campaign opened this incident for one Arbiter-confirmed candidate. */
  campaignCandidate?: { campaignId: string; candidateId: string };
  huntSummary?: {
    status: 'not_run' | 'clean' | 'hits_found';
    matchCount: number;
    firstSeenAt: string | null;
    lastSeenAt: string | null;
  };
}

export interface IncidentRecord {
  id: string;
  orgId: string;
  source: IncidentSource;
  targetId: string;
  advisoryId: string | null;
  assignmentId: string;
  sessionId: string;
  accountableHumanId: string;
  status: IncidentStatus;
  severity: AdvisorySeverity | null;
  title: string;
  containmentMode: ContainmentMode;
  containmentNote: string | null;
  statusReason: string | null;
  detail: IncidentDetailMetadata;
  version: number;
  openedAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface SecurityFindingRecord {
  id: string;
  orgId: string;
  incidentId: string;
  findingKey: string;
  title: string;
  vulnClass: VulnClass;
  severity: AdvisorySeverity;
  status: FindingStatus;
  branchName: string | null;
  diffSha256: string | null;
  publishedIdempotencyKey: string | null;
  prNumber: number | null;
  prUrl: string | null;
  publishMode: PublishMode | null;
  policyId: string | null;
  approvalRequestId: string | null;
  oracle: FrozenImpactOracle | null;
  finalVerification: FinalVerification | null;
  /** Design §14.8: system, entry member and its exposure (set at confirmation), repo to fix (Blue). */
  systemId: string | null;
  entryServiceId: string | null;
  entryExposure: EntryExposure | null;
  fixTargetId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FindingSystemFields {
  systemId: string | null;
  entryServiceId: string | null;
  entryExposure: EntryExposure | null;
}

export interface EngagementRoundRecord {
  id: string;
  orgId: string;
  incidentId: string;
  findingId: string;
  roundNumber: number;
  status: EngagementRoundStatus;
  remediationPlan: RemediationPlan | null;
  patchDiffSha256: string | null;
  phase1Passed: boolean | null;
  variantsTried: number;
  winningVariantIds: string[];
  oracleRetries: number;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface WorkArtifactRecord {
  id: string;
  orgId: string;
  assignmentId: string;
  sessionId: string;
  artifactType: string;
  uriOrPath: string;
  checksum: string;
  provenance: Record<string, unknown>;
  reviewStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuntimeEventRecord {
  id: string;
  orgId: string;
  sessionId: string;
  correlationId: string;
  sequenceNumber: number;
  idempotencyKey: string;
  eventType: SecurityEventType;
  origin: string;
  payload: Record<string, unknown>;
  occurredAt: string;
}

export interface IncidentsRepository {
  createSession(
    ctx: RequestContext,
    input: {
      assignmentId: string;
      workerId: string;
      providerAdapter: string;
      environmentRef: string;
      status: string;
      nowIso: string;
    },
  ): Promise<{ id: string }>;
  updateSessionStatus(
    ctx: RequestContext,
    input: { sessionId: string; status: string; endedAt: string | null; nowIso: string },
  ): Promise<void>;
  appendRuntimeEvent(
    ctx: RequestContext,
    input: {
      sessionId: string;
      eventType: SecurityEventType;
      origin: string;
      payload: Record<string, unknown>;
      nowIso: string;
    },
  ): Promise<RuntimeEventRecord>;
  listRuntimeEvents(
    orgId: string,
    sessionId: string,
    afterCursor?: number,
  ): Promise<RuntimeEventRecord[]>;
  createIncident(
    ctx: RequestContext,
    input: {
      source: IncidentSource;
      targetId: string;
      advisoryId: string | null;
      assignmentId: string;
      sessionId: string;
      accountableHumanId: string;
      status: IncidentStatus;
      severity: AdvisorySeverity | null;
      title: string;
      nowIso: string;
    },
  ): Promise<IncidentRecord>;
  getIncidentById(orgId: string, incidentId: string): Promise<IncidentRecord | null>;
  listIncidents(
    orgId: string,
    filter?: { status?: IncidentStatus; source?: IncidentSource; targetId?: string },
  ): Promise<IncidentRecord[]>;
  /** incidentId -> number of findings, for list views. */
  countFindingsByIncident(orgId: string): Promise<Map<string, number>>;
  updateIncidentStatus(
    ctx: RequestContext,
    input: {
      incidentId: string;
      expectedVersion: number;
      status: IncidentStatus;
      statusReason: string;
      containmentMode?: ContainmentMode;
      containmentNote?: string | null;
      closedAt: string | null;
      nowIso: string;
    },
  ): Promise<IncidentRecord>;
  updateIncidentDetail(
    ctx: RequestContext,
    input: {
      incidentId: string;
      title?: string;
      severity?: AdvisorySeverity | null;
      containmentMode?: ContainmentMode;
      containmentNote?: string | null;
      detail: IncidentDetailMetadata;
      nowIso: string;
    },
  ): Promise<IncidentRecord>;
  createFinding(
    ctx: RequestContext,
    input: {
      incidentId: string;
      findingKey: string;
      title: string;
      vulnClass: VulnClass;
      severity: AdvisorySeverity;
      status: FindingStatus;
      branchName: string | null;
      oracle: FrozenImpactOracle | null;
      system?: FindingSystemFields;
      nowIso: string;
    },
  ): Promise<SecurityFindingRecord>;
  /** Design §14.8: the member Blue patches, and the fix branch now living in that repo. */
  setFindingFixTarget(
    ctx: RequestContext,
    input: { incidentId: string; findingId: string; fixTargetId: string; branchName: string; nowIso: string },
  ): Promise<SecurityFindingRecord>;
  getFindingById(
    orgId: string,
    incidentId: string,
    findingId: string,
  ): Promise<SecurityFindingRecord | null>;
  listFindingsByIncident(orgId: string, incidentId: string): Promise<SecurityFindingRecord[]>;
  updateFinding(
    ctx: RequestContext,
    input: {
      incidentId: string;
      findingId: string;
      status: FindingStatus;
      branchName?: string | null;
      diffSha256?: string | null;
      publishedIdempotencyKey?: string | null;
      prNumber?: number | null;
      prUrl?: string | null;
      publishMode?: PublishMode | null;
      policyId?: string | null;
      approvalRequestId?: string | null;
      finalVerification?: FinalVerification | null;
      nowIso: string;
    },
  ): Promise<SecurityFindingRecord>;
  getRoundByNumber(
    orgId: string,
    findingId: string,
    roundNumber: number,
  ): Promise<EngagementRoundRecord | null>;
  listRoundsByFinding(orgId: string, findingId: string): Promise<EngagementRoundRecord[]>;
  createRound(
    ctx: RequestContext,
    input: {
      incidentId: string;
      findingId: string;
      roundNumber: number;
      status: EngagementRoundStatus;
      remediationPlan: RemediationPlan | null;
      patchDiffSha256: string | null;
      phase1Passed: boolean | null;
      variantsTried: number;
      winningVariantIds: string[];
      oracleRetries: number;
      completedAt: string | null;
      nowIso: string;
    },
  ): Promise<EngagementRoundRecord>;
  updateRound(
    ctx: RequestContext,
    input: {
      roundId: string;
      status: EngagementRoundStatus;
      remediationPlan?: RemediationPlan | null;
      patchDiffSha256?: string | null;
      phase1Passed?: boolean | null;
      variantsTried: number;
      winningVariantIds: string[];
      oracleRetries: number;
      completedAt: string | null;
      nowIso: string;
    },
  ): Promise<EngagementRoundRecord>;
  createWorkArtifact(
    ctx: RequestContext,
    input: {
      assignmentId: string;
      sessionId: string;
      artifactType: string;
      uriOrPath: string;
      checksum: string;
      provenance: Record<string, unknown>;
      reviewStatus?: string;
      nowIso: string;
    },
  ): Promise<WorkArtifactRecord>;
  listWorkArtifactsBySession(orgId: string, sessionId: string): Promise<WorkArtifactRecord[]>;
  createTrustReport(ctx: RequestContext, report: TrustReport): Promise<TrustReport & { id: string }>;
  /** Newest first. */
  listTrustReportsByIncident(orgId: string, incidentId: string): Promise<Array<TrustReport & { id: string }>>;
  getLatestTrustReportByFinding(orgId: string, findingId: string): Promise<(TrustReport & { id: string }) | null>;
}

function mapIncidentRow(row: typeof securityIncidents.$inferSelect): IncidentRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    source: row.source as IncidentSource,
    targetId: row.targetId,
    advisoryId: row.advisoryId,
    assignmentId: row.assignmentId,
    sessionId: row.sessionId,
    accountableHumanId: row.accountableHumanId,
    status: row.status as IncidentStatus,
    severity: (row.severity as AdvisorySeverity | null) ?? null,
    title: row.title,
    containmentMode: row.containmentMode as ContainmentMode,
    containmentNote: row.containmentNote,
    statusReason: row.statusReason,
    detail: JSON.parse(row.detailJson || '{}') as IncidentDetailMetadata,
    version: row.version,
    openedAt: row.openedAt,
    updatedAt: row.updatedAt,
    closedAt: row.closedAt,
  };
}

function mapFindingRow(row: typeof securityFindings.$inferSelect): SecurityFindingRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    incidentId: row.incidentId,
    findingKey: row.findingKey,
    title: row.title,
    vulnClass: row.vulnClass as VulnClass,
    severity: row.severity as AdvisorySeverity,
    status: row.status as FindingStatus,
    branchName: row.branchName,
    diffSha256: row.diffSha256,
    publishedIdempotencyKey: row.publishedIdempotencyKey,
    prNumber: row.prNumber,
    prUrl: row.prUrl,
    publishMode: (row.publishMode as PublishMode | null) ?? null,
    policyId: row.policyId,
    approvalRequestId: row.approvalRequestId,
    oracle: row.oracleJson ? (JSON.parse(row.oracleJson) as FrozenImpactOracle) : null,
    finalVerification: row.finalVerificationJson
      ? (JSON.parse(row.finalVerificationJson) as FinalVerification)
      : null,
    systemId: row.systemId,
    entryServiceId: row.entryServiceId,
    entryExposure: (row.entryExposure as EntryExposure | null) ?? null,
    fixTargetId: row.fixTargetId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapRoundRow(row: typeof engagementRounds.$inferSelect): EngagementRoundRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    incidentId: row.incidentId,
    findingId: row.findingId,
    roundNumber: row.roundNumber,
    status: row.status as EngagementRoundStatus,
    remediationPlan: row.remediationPlanJson
      ? (JSON.parse(row.remediationPlanJson) as RemediationPlan)
      : null,
    patchDiffSha256: row.patchDiffSha256,
    phase1Passed: row.phase1Passed,
    variantsTried: row.variantsTried,
    winningVariantIds: JSON.parse(row.winningVariantIdsJson || '[]') as string[],
    oracleRetries: row.oracleRetries,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    updatedAt: row.updatedAt,
  };
}

function mapTrustReportRow(row: typeof trustReports.$inferSelect): TrustReport & { id: string } {
  return {
    id: row.id,
    ...trustReportSchema.parse({
      incidentId: row.incidentId,
      findingId: row.findingId,
      diffSha256: row.diffSha256,
      verdict: row.verdict,
      gates: JSON.parse(row.gatesJson || '[]') as unknown,
      changeClass: row.changeClass,
      changeClassReasons: JSON.parse(row.changeClassReasonsJson || '[]') as unknown,
      autonomyLevel: row.autonomyLevel,
      autonomyReason: row.autonomyReason,
      warnings: JSON.parse(row.warningsJson || '[]') as unknown,
      advisoryReview: row.advisoryReviewJson ? (JSON.parse(row.advisoryReviewJson) as unknown) : null,
      judgeSessionId: row.judgeSessionId ?? null,
      createdAt: row.createdAt,
    }),
  };
}

export function createIncidentsRepository(client: DatabaseClient): IncidentsRepository {
  return {
    async createSession(ctx, input) {
      const id = `sess_${randomUUID()}`;
      await client.db.insert(workSessions).values({
        id,
        orgId: ctx.orgId,
        assignmentId: input.assignmentId,
        workerId: input.workerId,
        providerAdapter: input.providerAdapter,
        runtimeSessionId: null,
        environmentRef: input.environmentRef,
        status: input.status,
        eventCursor: 0,
        startedAt: input.nowIso,
        endedAt: null,
        createdBy: ctx.actorId,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });
      return { id };
    },

    async updateSessionStatus(ctx, input) {
      await client.db
        .update(workSessions)
        .set({
          status: input.status,
          endedAt: input.endedAt,
          updatedAt: input.nowIso,
        })
        .where(and(eq(workSessions.orgId, ctx.orgId), eq(workSessions.id, input.sessionId)));
    },

    async appendRuntimeEvent(ctx, input) {
      const session = await client.db
        .select()
        .from(workSessions)
        .where(and(eq(workSessions.orgId, ctx.orgId), eq(workSessions.id, input.sessionId)))
        .get();

      if (!session) {
        throw new NotFoundError(`WorkSession ${input.sessionId} not found in org ${ctx.orgId}`);
      }

      const nextSequence = session.eventCursor + 1;
      const id = `evt_${randomUUID()}`;
      const idempotencyKey = `${input.sessionId}:${nextSequence}:${id}`;

      await client.db
        .update(workSessions)
        .set({
          eventCursor: nextSequence,
          updatedAt: input.nowIso,
        })
        .where(and(eq(workSessions.orgId, ctx.orgId), eq(workSessions.id, input.sessionId)));

      await client.db.insert(runtimeEvents).values({
        id,
        orgId: ctx.orgId,
        sessionId: input.sessionId,
        correlationId: ctx.correlationId,
        sequenceNumber: nextSequence,
        idempotencyKey,
        eventType: input.eventType,
        origin: input.origin,
        sanitizedPayloadJson: JSON.stringify(input.payload),
        occurredAt: input.nowIso,
      });

      return {
        id,
        orgId: ctx.orgId,
        sessionId: input.sessionId,
        correlationId: ctx.correlationId,
        sequenceNumber: nextSequence,
        idempotencyKey,
        eventType: input.eventType,
        origin: input.origin,
        payload: input.payload,
        occurredAt: input.nowIso,
      };
    },

    async listRuntimeEvents(orgId, sessionId, afterCursor = 0) {
      const rows = await client.db
        .select()
        .from(runtimeEvents)
        .where(
          and(
            eq(runtimeEvents.orgId, orgId),
            eq(runtimeEvents.sessionId, sessionId),
            gt(runtimeEvents.sequenceNumber, afterCursor),
          ),
        )
        .orderBy(asc(runtimeEvents.sequenceNumber))
        .all();

      return rows.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        sessionId: row.sessionId,
        correlationId: row.correlationId,
        sequenceNumber: row.sequenceNumber,
        idempotencyKey: row.idempotencyKey,
        eventType: row.eventType as SecurityEventType,
        origin: row.origin,
        payload: JSON.parse(row.sanitizedPayloadJson || '{}') as Record<string, unknown>,
        occurredAt: row.occurredAt,
      }));
    },

    async createIncident(ctx, input) {
      const id = `inc_${randomUUID()}`;
      await client.db.insert(securityIncidents).values({
        id,
        orgId: ctx.orgId,
        source: input.source,
        targetId: input.targetId,
        advisoryId: input.advisoryId,
        assignmentId: input.assignmentId,
        sessionId: input.sessionId,
        accountableHumanId: input.accountableHumanId,
        status: input.status,
        severity: input.severity,
        title: input.title,
        containmentMode: 'none',
        containmentNote: null,
        statusReason: null,
        detailJson: '{}',
        version: 1,
        openedAt: input.nowIso,
        updatedAt: input.nowIso,
        closedAt: null,
      });

      return {
        id,
        orgId: ctx.orgId,
        source: input.source,
        targetId: input.targetId,
        advisoryId: input.advisoryId,
        assignmentId: input.assignmentId,
        sessionId: input.sessionId,
        accountableHumanId: input.accountableHumanId,
        status: input.status,
        severity: input.severity,
        title: input.title,
        containmentMode: 'none',
        containmentNote: null,
        statusReason: null,
        detail: {},
        version: 1,
        openedAt: input.nowIso,
        updatedAt: input.nowIso,
        closedAt: null,
      };
    },

    async getIncidentById(orgId, incidentId) {
      const row = await client.db
        .select()
        .from(securityIncidents)
        .where(and(eq(securityIncidents.orgId, orgId), eq(securityIncidents.id, incidentId)))
        .get();
      return row ? mapIncidentRow(row) : null;
    },

    async listIncidents(orgId, filter) {
      const conditions = [eq(securityIncidents.orgId, orgId)];
      if (filter?.status) {
        conditions.push(eq(securityIncidents.status, filter.status));
      }
      if (filter?.source) {
        conditions.push(eq(securityIncidents.source, filter.source));
      }
      if (filter?.targetId) {
        conditions.push(eq(securityIncidents.targetId, filter.targetId));
      }

      const rows = await client.db
        .select()
        .from(securityIncidents)
        .where(and(...conditions))
        .orderBy(desc(securityIncidents.openedAt))
        .all();
      return rows.map(mapIncidentRow);
    },

    async countFindingsByIncident(orgId) {
      const rows = await client.db
        .select({ incidentId: securityFindings.incidentId, total: count() })
        .from(securityFindings)
        .where(eq(securityFindings.orgId, orgId))
        .groupBy(securityFindings.incidentId)
        .all();
      return new Map(rows.map((row) => [row.incidentId, row.total]));
    },

    async updateIncidentStatus(ctx, input) {
      const existing = await this.getIncidentById(ctx.orgId, input.incidentId);
      if (!existing) {
        throw new NotFoundError(`Incident ${input.incidentId} not found in org ${ctx.orgId}`);
      }
      if (existing.version !== input.expectedVersion) {
        throw new ConflictError(
          `Incident ${input.incidentId} version mismatch (expected ${input.expectedVersion}, actual ${existing.version})`,
        );
      }

      const nextVersion = existing.version + 1;
      const containmentMode = input.containmentMode ?? existing.containmentMode;
      const containmentNote =
        input.containmentNote !== undefined ? input.containmentNote : existing.containmentNote;

      await client.db
        .update(securityIncidents)
        .set({
          status: input.status,
          statusReason: input.statusReason,
          containmentMode,
          containmentNote,
          version: nextVersion,
          updatedAt: input.nowIso,
          closedAt: input.closedAt,
        })
        .where(
          and(
            eq(securityIncidents.orgId, ctx.orgId),
            eq(securityIncidents.id, input.incidentId),
            eq(securityIncidents.version, input.expectedVersion),
          ),
        );

      return {
        ...existing,
        status: input.status,
        statusReason: input.statusReason,
        containmentMode,
        containmentNote,
        version: nextVersion,
        updatedAt: input.nowIso,
        closedAt: input.closedAt,
      };
    },

    async updateIncidentDetail(ctx, input) {
      const existing = await this.getIncidentById(ctx.orgId, input.incidentId);
      if (!existing) {
        throw new NotFoundError(`Incident ${input.incidentId} not found in org ${ctx.orgId}`);
      }

      const nextTitle = input.title ?? existing.title;
      const nextSeverity = input.severity !== undefined ? input.severity : existing.severity;
      const nextContainmentMode = input.containmentMode ?? existing.containmentMode;
      const nextContainmentNote =
        input.containmentNote !== undefined ? input.containmentNote : existing.containmentNote;

      await client.db
        .update(securityIncidents)
        .set({
          title: nextTitle,
          severity: nextSeverity,
          containmentMode: nextContainmentMode,
          containmentNote: nextContainmentNote,
          detailJson: JSON.stringify(input.detail),
          updatedAt: input.nowIso,
        })
        .where(and(eq(securityIncidents.orgId, ctx.orgId), eq(securityIncidents.id, input.incidentId)));

      return {
        ...existing,
        title: nextTitle,
        severity: nextSeverity,
        containmentMode: nextContainmentMode,
        containmentNote: nextContainmentNote,
        detail: input.detail,
        updatedAt: input.nowIso,
      };
    },

    async createFinding(ctx, input) {
      const id = `fnd_${randomUUID()}`;
      await client.db.insert(securityFindings).values({
        id,
        orgId: ctx.orgId,
        incidentId: input.incidentId,
        findingKey: input.findingKey,
        title: input.title,
        vulnClass: input.vulnClass,
        severity: input.severity,
        status: input.status,
        branchName: input.branchName,
        diffSha256: null,
        publishedIdempotencyKey: null,
        prNumber: null,
        prUrl: null,
        publishMode: null,
        policyId: null,
        approvalRequestId: null,
        oracleJson: input.oracle ? JSON.stringify(input.oracle) : null,
        finalVerificationJson: null,
        systemId: input.system?.systemId ?? null,
        entryServiceId: input.system?.entryServiceId ?? null,
        entryExposure: input.system?.entryExposure ?? null,
        fixTargetId: null,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });

      return {
        id,
        orgId: ctx.orgId,
        incidentId: input.incidentId,
        findingKey: input.findingKey,
        title: input.title,
        vulnClass: input.vulnClass,
        severity: input.severity,
        status: input.status,
        branchName: input.branchName,
        diffSha256: null,
        publishedIdempotencyKey: null,
        prNumber: null,
        prUrl: null,
        publishMode: null,
        policyId: null,
        approvalRequestId: null,
        oracle: input.oracle,
        finalVerification: null,
        systemId: input.system?.systemId ?? null,
        entryServiceId: input.system?.entryServiceId ?? null,
        entryExposure: input.system?.entryExposure ?? null,
        fixTargetId: null,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
    },

    async setFindingFixTarget(ctx, input) {
      await client.db
        .update(securityFindings)
        .set({ fixTargetId: input.fixTargetId, branchName: input.branchName, updatedAt: input.nowIso })
        .where(
          and(
            eq(securityFindings.orgId, ctx.orgId),
            eq(securityFindings.incidentId, input.incidentId),
            eq(securityFindings.id, input.findingId),
          ),
        );
      const row = await client.db
        .select()
        .from(securityFindings)
        .where(and(eq(securityFindings.orgId, ctx.orgId), eq(securityFindings.id, input.findingId)))
        .get();
      if (!row) throw new NotFoundError(`Finding ${input.findingId} not found`);
      return mapFindingRow(row);
    },

    async getFindingById(orgId, incidentId, findingId) {
      const row = await client.db
        .select()
        .from(securityFindings)
        .where(
          and(
            eq(securityFindings.orgId, orgId),
            eq(securityFindings.incidentId, incidentId),
            eq(securityFindings.id, findingId),
          ),
        )
        .get();
      return row ? mapFindingRow(row) : null;
    },

    async listFindingsByIncident(orgId, incidentId) {
      const rows = await client.db
        .select()
        .from(securityFindings)
        .where(and(eq(securityFindings.orgId, orgId), eq(securityFindings.incidentId, incidentId)))
        .orderBy(asc(securityFindings.createdAt))
        .all();
      return rows.map(mapFindingRow);
    },

    async updateFinding(ctx, input) {
      const existing = await this.getFindingById(ctx.orgId, input.incidentId, input.findingId);
      if (!existing) {
        throw new NotFoundError(
          `Finding ${input.findingId} not found in incident ${input.incidentId}`,
        );
      }

      const next: SecurityFindingRecord = {
        ...existing,
        status: input.status,
        branchName: input.branchName !== undefined ? input.branchName : existing.branchName,
        diffSha256: input.diffSha256 !== undefined ? input.diffSha256 : existing.diffSha256,
        publishedIdempotencyKey:
          input.publishedIdempotencyKey !== undefined
            ? input.publishedIdempotencyKey
            : existing.publishedIdempotencyKey,
        prNumber: input.prNumber !== undefined ? input.prNumber : existing.prNumber,
        prUrl: input.prUrl !== undefined ? input.prUrl : existing.prUrl,
        publishMode: input.publishMode !== undefined ? input.publishMode : existing.publishMode,
        policyId: input.policyId !== undefined ? input.policyId : existing.policyId,
        approvalRequestId:
          input.approvalRequestId !== undefined
            ? input.approvalRequestId
            : existing.approvalRequestId,
        finalVerification:
          input.finalVerification !== undefined
            ? input.finalVerification
            : existing.finalVerification,
        updatedAt: input.nowIso,
      };

      await client.db
        .update(securityFindings)
        .set({
          status: next.status,
          branchName: next.branchName,
          diffSha256: next.diffSha256,
          publishedIdempotencyKey: next.publishedIdempotencyKey,
          prNumber: next.prNumber,
          prUrl: next.prUrl,
          publishMode: next.publishMode,
          policyId: next.policyId,
          approvalRequestId: next.approvalRequestId,
          finalVerificationJson: next.finalVerification
            ? JSON.stringify(next.finalVerification)
            : null,
          updatedAt: next.updatedAt,
        })
        .where(
          and(
            eq(securityFindings.orgId, ctx.orgId),
            eq(securityFindings.incidentId, input.incidentId),
            eq(securityFindings.id, input.findingId),
          ),
        );

      return next;
    },

    async getRoundByNumber(orgId, findingId, roundNumber) {
      const row = await client.db
        .select()
        .from(engagementRounds)
        .where(
          and(
            eq(engagementRounds.orgId, orgId),
            eq(engagementRounds.findingId, findingId),
            eq(engagementRounds.roundNumber, roundNumber),
          ),
        )
        .get();
      return row ? mapRoundRow(row) : null;
    },

    async listRoundsByFinding(orgId, findingId) {
      const rows = await client.db
        .select()
        .from(engagementRounds)
        .where(and(eq(engagementRounds.orgId, orgId), eq(engagementRounds.findingId, findingId)))
        .orderBy(asc(engagementRounds.roundNumber))
        .all();
      return rows.map(mapRoundRow);
    },

    async createRound(ctx, input) {
      const id = `rnd_${randomUUID()}`;
      await client.db.insert(engagementRounds).values({
        id,
        orgId: ctx.orgId,
        incidentId: input.incidentId,
        findingId: input.findingId,
        roundNumber: input.roundNumber,
        status: input.status,
        remediationPlanJson: input.remediationPlan ? JSON.stringify(input.remediationPlan) : null,
        patchDiffSha256: input.patchDiffSha256,
        phase1Passed: input.phase1Passed,
        variantsTried: input.variantsTried,
        winningVariantIdsJson: JSON.stringify(input.winningVariantIds),
        oracleRetries: input.oracleRetries,
        startedAt: input.nowIso,
        completedAt: input.completedAt,
        updatedAt: input.nowIso,
      });

      return {
        id,
        orgId: ctx.orgId,
        incidentId: input.incidentId,
        findingId: input.findingId,
        roundNumber: input.roundNumber,
        status: input.status,
        remediationPlan: input.remediationPlan,
        patchDiffSha256: input.patchDiffSha256,
        phase1Passed: input.phase1Passed,
        variantsTried: input.variantsTried,
        winningVariantIds: input.winningVariantIds,
        oracleRetries: input.oracleRetries,
        startedAt: input.nowIso,
        completedAt: input.completedAt,
        updatedAt: input.nowIso,
      };
    },

    async updateRound(ctx, input) {
      const existing = await client.db
        .select()
        .from(engagementRounds)
        .where(and(eq(engagementRounds.orgId, ctx.orgId), eq(engagementRounds.id, input.roundId)))
        .get();

      if (!existing) {
        throw new NotFoundError(`EngagementRound ${input.roundId} not found in org ${ctx.orgId}`);
      }

      const mapped = mapRoundRow(existing);
      const next: EngagementRoundRecord = {
        ...mapped,
        status: input.status,
        remediationPlan:
          input.remediationPlan !== undefined ? input.remediationPlan : mapped.remediationPlan,
        patchDiffSha256:
          input.patchDiffSha256 !== undefined ? input.patchDiffSha256 : mapped.patchDiffSha256,
        phase1Passed: input.phase1Passed !== undefined ? input.phase1Passed : mapped.phase1Passed,
        variantsTried: input.variantsTried,
        winningVariantIds: input.winningVariantIds,
        oracleRetries: input.oracleRetries,
        completedAt: input.completedAt,
        updatedAt: input.nowIso,
      };

      await client.db
        .update(engagementRounds)
        .set({
          status: next.status,
          remediationPlanJson: next.remediationPlan ? JSON.stringify(next.remediationPlan) : null,
          patchDiffSha256: next.patchDiffSha256,
          phase1Passed: next.phase1Passed,
          variantsTried: next.variantsTried,
          winningVariantIdsJson: JSON.stringify(next.winningVariantIds),
          oracleRetries: next.oracleRetries,
          completedAt: next.completedAt,
          updatedAt: next.updatedAt,
        })
        .where(and(eq(engagementRounds.orgId, ctx.orgId), eq(engagementRounds.id, input.roundId)));

      return next;
    },

    async createWorkArtifact(ctx, input) {
      const id = `art_${randomUUID()}`;
      await client.db.insert(workArtifacts).values({
        id,
        orgId: ctx.orgId,
        assignmentId: input.assignmentId,
        sessionId: input.sessionId,
        artifactType: input.artifactType,
        uriOrPath: input.uriOrPath,
        checksum: input.checksum,
        provenanceJson: JSON.stringify(input.provenance),
        reviewStatus: input.reviewStatus ?? 'recorded',
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });

      return {
        id,
        orgId: ctx.orgId,
        assignmentId: input.assignmentId,
        sessionId: input.sessionId,
        artifactType: input.artifactType,
        uriOrPath: input.uriOrPath,
        checksum: input.checksum,
        provenance: input.provenance,
        reviewStatus: input.reviewStatus ?? 'recorded',
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
    },

    async listWorkArtifactsBySession(orgId, sessionId) {
      const rows = await client.db
        .select()
        .from(workArtifacts)
        .where(and(eq(workArtifacts.orgId, orgId), eq(workArtifacts.sessionId, sessionId)))
        .orderBy(asc(workArtifacts.createdAt))
        .all();

      return rows.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        assignmentId: row.assignmentId,
        sessionId: row.sessionId,
        artifactType: row.artifactType,
        uriOrPath: row.uriOrPath,
        checksum: row.checksum,
        provenance: JSON.parse(row.provenanceJson || '{}') as Record<string, unknown>,
        reviewStatus: row.reviewStatus,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }));
    },

    async createTrustReport(ctx, rawReport) {
      const report = trustReportSchema.parse(rawReport);
      const id = `trr_${randomUUID()}`;
      await client.db.insert(trustReports).values({
        id,
        orgId: ctx.orgId,
        incidentId: report.incidentId,
        findingId: report.findingId,
        diffSha256: report.diffSha256,
        verdict: report.verdict,
        gatesJson: JSON.stringify(report.gates),
        changeClass: report.changeClass,
        changeClassReasonsJson: JSON.stringify(report.changeClassReasons),
        autonomyLevel: report.autonomyLevel,
        autonomyReason: report.autonomyReason,
        warningsJson: JSON.stringify(report.warnings),
        advisoryReviewJson: report.advisoryReview ? JSON.stringify(report.advisoryReview) : null,
        judgeSessionId: report.judgeSessionId ?? null,
        createdAt: report.createdAt,
      });
      return { id, ...report };
    },

    async listTrustReportsByIncident(orgId, incidentId) {
      const rows = await client.db
        .select()
        .from(trustReports)
        .where(and(eq(trustReports.orgId, orgId), eq(trustReports.incidentId, incidentId)))
        .orderBy(desc(trustReports.createdAt), desc(trustReports.id))
        .all();
      return rows.map(mapTrustReportRow);
    },

    async getLatestTrustReportByFinding(orgId, findingId) {
      const row = await client.db
        .select()
        .from(trustReports)
        .where(and(eq(trustReports.orgId, orgId), eq(trustReports.findingId, findingId)))
        .orderBy(desc(trustReports.createdAt), desc(trustReports.id))
        .limit(1)
        .get();
      return row ? mapTrustReportRow(row) : null;
    },
  };
}
