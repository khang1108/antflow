import { createHash } from "node:crypto";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../core/errors";
import { createSecretRedactor } from "../../engine/guardrails/secretRedactor";
import type { Clock } from "../../core/security";
import type { DatabaseClient } from "../../db/client";
import type { AssignmentRepository } from "../../platform/workers/assignment.repository";
import type { AuditRepository } from "../../core/auditRepository";
import type { OrganizationRepository } from "../../platform/auth/organization.repository";
import type { RequestContext } from "../../core/context";
import type { WorkerRepository } from "../../platform/workers/worker.repository";
import type {
  AdvisorySeverity,
  FindingStatus,
  IncidentStatus,
  NotificationEventKind,
  TrustReport,
} from "../../contracts/incident";
import { trustReportSchema } from "../../contracts/incident";
import type { SecurityEventType } from "../../contracts/types";
import type {
  EngagementRoundRecord,
  IncidentRecord,
  IncidentsRepository,
  SecurityFindingRecord,
  WorkArtifactRecord,
} from "./incidents.repository";
import {
  attachFindingInputSchema,
  listIncidentsFilterSchema,
  openIncidentInputSchema,
  patchIncidentDetailInputSchema,
  recordRoundInputSchema,
  transitionFindingInputSchema,
  transitionIncidentInputSchema,
  type AttachFindingInput,
  type ListIncidentsFilter,
  type OpenIncidentInput,
  type PatchIncidentDetailInput,
  type RecordRoundInput,
  type TransitionFindingInput,
  type TransitionIncidentInput,
} from "./incidents.schemas";
import {
  InvalidTransition,
  TERMINAL_ROUND_STATUSES,
  assertFindingTransition,
  assertIncidentTransition,
  assertRoundTransition,
  isTerminalIncidentStatus,
} from "./incidents.stateMachine";

export interface OutboxEnqueueInput {
  incidentId: string;
  targetId: string;
  eventKind: NotificationEventKind;
  dedupeKey?: string;
  severity: AdvisorySeverity;
  title: string;
  summary: string;
}

export interface NotificationOutboxWriter {
  enqueue(ctx: RequestContext, input: OutboxEnqueueInput): Promise<void>;
}

export const noopNotificationOutboxWriter: NotificationOutboxWriter = {
  async enqueue() {
    // Replaced in B11 by the SQLite notification_outbox writer.
  },
};

export interface IncidentFindingWithRounds extends SecurityFindingRecord {
  rounds: EngagementRoundRecord[];
}

export interface IncidentDetailResult {
  incident: IncidentRecord;
  findings: IncidentFindingWithRounds[];
  artifacts: WorkArtifactRecord[];
}

export interface IncidentService {
  open(ctx: RequestContext, input: OpenIncidentInput): Promise<IncidentRecord>;
  transition(
    ctx: RequestContext,
    incidentId: string,
    to: IncidentStatus,
    options: Omit<TransitionIncidentInput, "to">,
  ): Promise<IncidentRecord>;
  get(ctx: RequestContext, incidentId: string): Promise<IncidentDetailResult>;
  list(
    ctx: RequestContext,
    filter?: ListIncidentsFilter,
  ): Promise<IncidentRecord[]>;
  attachFinding(
    ctx: RequestContext,
    incidentId: string,
    input: AttachFindingInput,
  ): Promise<SecurityFindingRecord>;
  /** Design §14.8: records the member Blue patches (validated by the caller) and its fix branch. */
  setFindingFixTarget(
    ctx: RequestContext,
    incidentId: string,
    findingId: string,
    input: { fixTargetId: string; branchName: string },
  ): Promise<SecurityFindingRecord>;
  transitionFinding(
    ctx: RequestContext,
    incidentId: string,
    findingId: string,
    to: FindingStatus,
    options?: Omit<TransitionFindingInput, "to">,
  ): Promise<SecurityFindingRecord>;
  recordRound(
    ctx: RequestContext,
    incidentId: string,
    findingId: string,
    input: RecordRoundInput,
  ): Promise<EngagementRoundRecord>;
  patchDetail(
    ctx: RequestContext,
    incidentId: string,
    partial: PatchIncidentDetailInput,
  ): Promise<IncidentDetailResult>;
  emitEvent(
    ctx: RequestContext,
    incidentId: string,
    eventType: SecurityEventType,
    payload?: Record<string, unknown>,
  ): Promise<void>;
  /** Stores a Trust Report (redacted), audits it and emits TRUST_GATE_RESULT (+ CHANGE_CLASSIFIED when classified). */
  recordTrustReport(
    ctx: RequestContext,
    report: TrustReport,
  ): Promise<TrustReport & { id: string }>;
  /** Newest first, org-scoped. */
  listTrustReports(
    ctx: RequestContext,
    incidentId: string,
  ): Promise<Array<TrustReport & { id: string }>>;
}

export interface IncidentServiceDependencies {
  dbClient: DatabaseClient;
  incidentsRepo: IncidentsRepository;
  assignmentRepo: AssignmentRepository;
  workerRepo: WorkerRepository;
  orgRepo: OrganizationRepository;
  auditRepo: AuditRepository;
  clock: Clock;
  outboxWriter?: NotificationOutboxWriter;
}

function sha256Json(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value), "utf-8")
    .digest("hex");
}

function mapIncidentStatusToEventType(
  to: IncidentStatus,
  explicit?: SecurityEventType,
): SecurityEventType {
  if (explicit) return explicit;
  switch (to) {
    case "contained_remediating":
      return "EXPLOIT_CONFIRMED";
    case "rolling_out":
      return "ROLLOUT_STARTED";
    case "awaiting_approval":
      return "APPROVAL_REQUIRED";
    case "pr_opened":
      return "DRAFT_PR_AUTO_OPENED";
    case "escalated":
      return "INCIDENT_ESCALATED";
    case "resolved":
      return "INCIDENT_RESOLVED";
    case "failed":
      return "AUDIT_FAILED";
    case "not_affected":
    case "not_reachable":
    case "unsupported_runtime":
    case "inconclusive":
    case "not_exploitable":
    case "cancelled":
      return "AUDIT_COMPLETED";
    case "triaging":
    case "exploiting":
    case "received":
      return "NODE_STARTED";
  }
}

function mapIncidentStatusToNotificationEvent(
  to: IncidentStatus,
): NotificationEventKind | null {
  switch (to) {
    case "contained_remediating":
      return "exploit_confirmed";
    // The rollout controller sends its own, more specific rollout_* notifications.
    case "rolling_out":
      return null;
    case "escalated":
      return "escalated";
    case "pr_opened":
      return "pr_opened";
    case "awaiting_approval":
      return "awaiting_approval";
    case "resolved":
      return "resolved";
    case "failed":
      return "failed";
    default:
      return null;
  }
}

function mapIncidentStatusToSessionStatus(status: IncidentStatus): string {
  if (status === "awaiting_approval") return "awaiting_approval";
  if (status === "failed") return "failed";
  if (status === "cancelled") return "cancelled";
  if (isTerminalIncidentStatus(status)) return "completed";
  return "running";
}

export function createIncidentService(
  deps: IncidentServiceDependencies,
): IncidentService {
  const {
    dbClient,
    incidentsRepo,
    assignmentRepo,
    workerRepo,
    orgRepo,
    auditRepo,
    clock,
  } = deps;
  const outboxWriter = deps.outboxWriter ?? noopNotificationOutboxWriter;
  const redactor = createSecretRedactor();

  async function resolveWorkerId(
    orgId: string,
    requestedWorkerId?: string,
  ): Promise<string> {
    if (requestedWorkerId) {
      const worker = await workerRepo.getById(orgId, requestedWorkerId);
      if (!worker) {
        throw new ValidationError(
          `Worker '${requestedWorkerId}' not found in organization '${orgId}'`,
        );
      }
      if (worker.lifecycleState !== "active") {
        throw new ValidationError(
          `Worker '${requestedWorkerId}' must be active to own an incident (state: ${worker.lifecycleState})`,
        );
      }
      return worker.id;
    }

    const orgWorkers = await workerRepo.listByOrg(orgId);
    const activeWorker = orgWorkers.find((w) => w.lifecycleState === "active");
    if (!activeWorker) {
      throw new ValidationError(
        `Organization '${orgId}' has no active DigitalWorker to own an incident assignment`,
      );
    }
    return activeWorker.id;
  }

  const service: IncidentService = {
    async open(ctx, rawInput) {
      const input = openIncidentInputSchema.parse(rawInput);
      const nowIso = clock.now().toISOString();

      const principal = await orgRepo.getPrincipalById(
        ctx.orgId,
        input.accountableHumanId,
      );
      if (!principal || principal.isActive === false) {
        throw new ValidationError(
          `Accountable human '${input.accountableHumanId}' was not found or is inactive in this organization`,
        );
      }

      const workerId = await resolveWorkerId(ctx.orgId, input.workerId);
      const title =
        input.title ??
        (input.advisoryId
          ? `[${input.source.toUpperCase()}] ${input.advisoryId} on ${input.targetId}`
          : `[${input.source.toUpperCase()}] Security incident on ${input.targetId}`);

      return dbClient.withTransaction(async () => {
        const assignment = await assignmentRepo.create(ctx, {
          workerId,
          title,
          goal: `Respond to ${input.source} security incident on target ${input.targetId}`,
          acceptanceCriteria: [
            "Assess exposure and reachability deterministically",
            "Prove exploitability in isolated sandbox before remediation",
            "Never merge pull requests without human review",
          ],
          priority:
            input.severity === "CRITICAL" || input.severity === "HIGH"
              ? "high"
              : "medium",
          status: "running",
          ownerPrincipalId: input.accountableHumanId,
        });

        const session = await incidentsRepo.createSession(ctx, {
          assignmentId: assignment.id,
          workerId,
          providerAdapter: "antflow_incident_pipeline",
          environmentRef: input.targetId,
          status: "running",
          nowIso,
        });

        const incident = await incidentsRepo.createIncident(ctx, {
          source: input.source,
          targetId: input.targetId,
          advisoryId: input.advisoryId ?? null,
          assignmentId: assignment.id,
          sessionId: session.id,
          accountableHumanId: input.accountableHumanId,
          status: "received",
          severity: input.severity ?? null,
          title,
          nowIso,
        });

        await auditRepo.append(ctx, {
          workerId,
          action: "incident.opened",
          targetType: "security_incident",
          targetId: incident.id,
          outcome: "success",
          evidence: {
            source: incident.source,
            targetId: incident.targetId,
            advisoryId: incident.advisoryId,
            assignmentId: assignment.id,
            sessionId: session.id,
          },
        });

        await incidentsRepo.appendRuntimeEvent(ctx, {
          sessionId: session.id,
          eventType: "INCIDENT_OPENED",
          origin: "incident-service",
          payload: {
            incidentId: incident.id,
            source: incident.source,
            targetId: incident.targetId,
            advisoryId: incident.advisoryId,
            status: incident.status,
          },
          nowIso,
        });

        return incident;
      });
    },

    async transition(ctx, incidentId, to, rawOptions) {
      const options = transitionIncidentInputSchema.parse({
        ...rawOptions,
        to,
      });
      const nowIso = clock.now().toISOString();

      return dbClient.withTransaction(async () => {
        const existing = await incidentsRepo.getIncidentById(
          ctx.orgId,
          incidentId,
        );
        if (!existing) {
          throw new NotFoundError(
            `Incident ${incidentId} not found in organization`,
          );
        }

        assertIncidentTransition(existing.status, options.to);
        // The reason is persisted on the incident row, the audit/outbox and the runtime event;
        // every copy is redacted (pipeline failure reasons can echo tool or app output).
        const safeReason = redactor.redact(options.reason);

        const terminal = isTerminalIncidentStatus(options.to);
        const updated = await incidentsRepo.updateIncidentStatus(ctx, {
          incidentId,
          expectedVersion: existing.version,
          status: options.to,
          statusReason: safeReason,
          containmentMode: options.containmentMode,
          containmentNote: options.containmentNote,
          closedAt: terminal ? nowIso : null,
          nowIso,
        });

        await incidentsRepo.updateSessionStatus(ctx, {
          sessionId: existing.sessionId,
          status: mapIncidentStatusToSessionStatus(options.to),
          endedAt: terminal ? nowIso : null,
          nowIso,
        });

        if (terminal) {
          const assignment = await assignmentRepo.getById(
            ctx.orgId,
            existing.assignmentId,
          );
          if (assignment && assignment.status === "running") {
            await assignmentRepo.updateStatus(ctx, {
              assignmentId: assignment.id,
              nextStatus:
                options.to === "cancelled"
                  ? "cancelled"
                  : options.to === "failed"
                    ? "blocked"
                    : "done",
              expectedVersion: assignment.version,
            });
          }
        }

        await auditRepo.append(ctx, {
          action: "incident.transitioned",
          targetType: "security_incident",
          targetId: incidentId,
          outcome: "success",
          evidence: {
            from: existing.status,
            to: options.to,
            reason: safeReason,
            evidence: redactor.redactObject(options.evidence ?? {}),
          },
        });

        // A staging canary ending hands the incident back to remediation; it is not a new exploit.
        const notifyEventKind = existing.status === "rolling_out"
          ? null
          : mapIncidentStatusToNotificationEvent(options.to);
        if (notifyEventKind) {
          await outboxWriter.enqueue(ctx, {
            incidentId,
            targetId: updated.targetId,
            eventKind: notifyEventKind,
            severity: updated.severity ?? "HIGH",
            title: updated.title,
            // Keep raw evidence and transition reasons out of notification payloads.
            summary: `Incident transitioned from ${existing.status} to ${options.to}.`,
          });
        }

        await incidentsRepo.appendRuntimeEvent(ctx, {
          sessionId: existing.sessionId,
          eventType: mapIncidentStatusToEventType(
            options.to,
            options.eventType,
          ),
          origin: "incident-service",
          payload: {
            incidentId,
            fromStatus: existing.status,
            toStatus: options.to,
            reason: safeReason,
            evidence: redactor.redactObject(options.evidence ?? {}),
          },
          nowIso,
        });

        return updated;
      });
    },

    async get(ctx, incidentId) {
      const incident = await incidentsRepo.getIncidentById(
        ctx.orgId,
        incidentId,
      );
      if (!incident) {
        throw new NotFoundError(
          `Incident ${incidentId} not found in organization`,
        );
      }

      const [findings, artifacts] = await Promise.all([
        incidentsRepo.listFindingsByIncident(ctx.orgId, incidentId),
        incidentsRepo.listWorkArtifactsBySession(ctx.orgId, incident.sessionId),
      ]);

      const findingsWithRounds: IncidentFindingWithRounds[] = await Promise.all(
        findings.map(async (finding) => ({
          ...finding,
          rounds: await incidentsRepo.listRoundsByFinding(
            ctx.orgId,
            finding.id,
          ),
        })),
      );

      return {
        incident,
        findings: findingsWithRounds,
        artifacts,
      };
    },

    async list(ctx, rawFilter) {
      const filter = rawFilter
        ? listIncidentsFilterSchema.parse(rawFilter)
        : undefined;
      return incidentsRepo.listIncidents(ctx.orgId, filter);
    },

    async attachFinding(ctx, incidentId, rawInput) {
      const input = attachFindingInputSchema.parse(rawInput);
      const nowIso = clock.now().toISOString();

      return dbClient.withTransaction(async () => {
        const incident = await incidentsRepo.getIncidentById(
          ctx.orgId,
          incidentId,
        );
        if (!incident) {
          throw new NotFoundError(
            `Incident ${incidentId} not found in organization`,
          );
        }

        const finding = await incidentsRepo.createFinding(ctx, {
          incidentId,
          findingKey: input.findingKey,
          title: input.title,
          vulnClass: input.vulnClass,
          severity: input.severity,
          status: "confirmed",
          branchName: input.branchName ?? null,
          oracle: input.oracle ?? null,
          system: {
            systemId: input.systemId ?? null,
            entryServiceId: input.entryServiceId ?? null,
            entryExposure: input.entryExposure ?? null,
          },
          nowIso,
        });

        await auditRepo.append(ctx, {
          action: "incident.finding_attached",
          targetType: "security_finding",
          targetId: finding.id,
          outcome: "success",
          evidence: {
            incidentId,
            findingKey: finding.findingKey,
            vulnClass: finding.vulnClass,
            severity: finding.severity,
          },
        });

        return finding;
      });
    },

    async setFindingFixTarget(ctx, incidentId, findingId, input) {
      const finding = await incidentsRepo.setFindingFixTarget(ctx, {
        incidentId,
        findingId,
        fixTargetId: input.fixTargetId,
        branchName: input.branchName,
        nowIso: clock.now().toISOString(),
      });
      await auditRepo.append(ctx, {
        action: "incident.finding_fix_target_set",
        targetType: "security_finding",
        targetId: findingId,
        outcome: "success",
        evidence: { incidentId, fixTargetId: input.fixTargetId, branchName: input.branchName },
      });
      return finding;
    },

    async transitionFinding(ctx, incidentId, findingId, to, rawOptions) {
      const options = transitionFindingInputSchema.parse({
        ...(rawOptions ?? {}),
        to,
      });
      const nowIso = clock.now().toISOString();

      return dbClient.withTransaction(async () => {
        const existing = await incidentsRepo.getFindingById(
          ctx.orgId,
          incidentId,
          findingId,
        );
        if (!existing) {
          throw new NotFoundError(
            `Finding ${findingId} not found in incident ${incidentId}`,
          );
        }

        assertFindingTransition(existing.status, options.to);

        const updated = await incidentsRepo.updateFinding(ctx, {
          incidentId,
          findingId,
          status: options.to,
          branchName: options.branchName,
          diffSha256: options.diffSha256,
          publishedIdempotencyKey: options.publishedIdempotencyKey,
          prNumber: options.prNumber,
          prUrl: options.prUrl,
          publishMode: options.publishMode,
          policyId: options.policyId,
          approvalRequestId: options.approvalRequestId,
          finalVerification: options.finalVerification,
          nowIso,
        });

        await auditRepo.append(ctx, {
          action: "incident.finding_transitioned",
          targetType: "security_finding",
          targetId: findingId,
          outcome: "success",
          evidence: {
            incidentId,
            from: existing.status,
            to: options.to,
            reason: options.reason ?? null,
          },
        });

        return updated;
      });
    },

    async recordRound(ctx, incidentId, findingId, rawInput) {
      const input = recordRoundInputSchema.parse(rawInput);
      const nowIso = clock.now().toISOString();

      return dbClient.withTransaction(async () => {
        const finding = await incidentsRepo.getFindingById(
          ctx.orgId,
          incidentId,
          findingId,
        );
        if (!finding) {
          throw new NotFoundError(
            `Finding ${findingId} not found in incident ${incidentId}`,
          );
        }

        if (finding.status !== "engaging") {
          throw new ConflictError(
            `Finding ${findingId} must be 'engaging' to record rounds (state: ${finding.status})`,
          );
        }

        const existingRound = await incidentsRepo.getRoundByNumber(
          ctx.orgId,
          findingId,
          input.roundNumber,
        );
        const completedAt = TERMINAL_ROUND_STATUSES.has(input.status)
          ? nowIso
          : null;

        const round = existingRound
          ? await (async () => {
              assertRoundTransition(existingRound.status, input.status);
              return incidentsRepo.updateRound(ctx, {
                roundId: existingRound.id,
                status: input.status,
                remediationPlan: input.remediationPlan,
                patchDiffSha256: input.patchDiffSha256,
                phase1Passed: input.phase1Passed,
                variantsTried: input.variantsTried,
                winningVariantIds: input.winningVariantIds,
                oracleRetries: input.oracleRetries,
                completedAt,
                nowIso,
              });
            })()
          : await (async () => {
              if (input.status !== "blue_patching") {
                throw new InvalidTransition(
                  "engagement_round",
                  "none",
                  input.status,
                );
              }
              if (input.roundNumber > 1) {
                const previous = await incidentsRepo.getRoundByNumber(
                  ctx.orgId,
                  findingId,
                  input.roundNumber - 1,
                );
                // 'abandoned': a human re-run continues after a round the previous run left open.
                if (!previous || (previous.status !== "bypassed" && previous.status !== "abandoned")) {
                  throw new ConflictError(
                    `Round ${input.roundNumber} requires round ${input.roundNumber - 1} to be 'bypassed' or 'abandoned'`,
                  );
                }
              }
              return incidentsRepo.createRound(ctx, {
                incidentId,
                findingId,
                roundNumber: input.roundNumber,
                status: input.status,
                remediationPlan: input.remediationPlan ?? null,
                patchDiffSha256: input.patchDiffSha256 ?? null,
                phase1Passed: input.phase1Passed ?? null,
                variantsTried: input.variantsTried,
                winningVariantIds: input.winningVariantIds,
                oracleRetries: input.oracleRetries,
                completedAt,
                nowIso,
              });
            })();

        await auditRepo.append(ctx, {
          action: "incident.engagement_round_recorded",
          targetType: "engagement_round",
          targetId: round.id,
          outcome: "success",
          evidence: {
            incidentId,
            findingId,
            roundNumber: round.roundNumber,
            status: round.status,
            variantsTried: round.variantsTried,
            winningCount: round.winningVariantIds.length,
          },
        });

        return round;
      });
    },

    async emitEvent(ctx, incidentId, eventType, payload = {}) {
      const nowIso = clock.now().toISOString();
      const incident = await incidentsRepo.getIncidentById(ctx.orgId, incidentId);
      if (!incident) {
        throw new NotFoundError(`Incident ${incidentId} not found in organization`);
      }
      await incidentsRepo.appendRuntimeEvent(ctx, {
        sessionId: incident.sessionId,
        eventType,
        origin: 'incident-service',
        payload: { incidentId, ...redactor.redactObject(payload) },
        nowIso,
      });
    },

    async recordTrustReport(ctx, rawReport) {
      const report = trustReportSchema.parse(redactor.redactObject(rawReport));
      const stored = await dbClient.withTransaction(async () => {
        const finding = await incidentsRepo.getFindingById(
          ctx.orgId,
          report.incidentId,
          report.findingId,
        );
        if (!finding) {
          throw new NotFoundError(
            `Finding ${report.findingId} not found in incident ${report.incidentId}`,
          );
        }
        const created = await incidentsRepo.createTrustReport(ctx, report);
        await auditRepo.append(ctx, {
          action: "incident.trust_report_recorded",
          targetType: "security_finding",
          targetId: report.findingId,
          outcome: "success",
          evidence: {
            incidentId: report.incidentId,
            trustReportId: created.id,
            diffSha256: report.diffSha256,
            verdict: report.verdict,
            failedGates: report.gates.filter((g) => !g.passed).map((g) => g.id),
            changeClass: report.changeClass,
            autonomyLevel: report.autonomyLevel,
          },
        });
        return created;
      });
      await service.emitEvent(ctx, report.incidentId, "TRUST_GATE_RESULT", {
        findingId: report.findingId,
        trustReportId: stored.id,
        diffSha256: report.diffSha256,
        verdict: report.verdict,
        gates: report.gates.map((g) => ({ id: g.id, passed: g.passed })),
      });
      if (report.changeClass !== null) {
        await service.emitEvent(ctx, report.incidentId, "CHANGE_CLASSIFIED", {
          findingId: report.findingId,
          trustReportId: stored.id,
          diffSha256: report.diffSha256,
          changeClass: report.changeClass,
          changeClassReasons: report.changeClassReasons,
          autonomyLevel: report.autonomyLevel,
          autonomyReason: report.autonomyReason,
          warnings: report.warnings,
        });
      }
      return stored;
    },

    async listTrustReports(ctx, incidentId) {
      const incident = await incidentsRepo.getIncidentById(ctx.orgId, incidentId);
      if (!incident) {
        throw new NotFoundError(`Incident ${incidentId} not found in organization`);
      }
      return incidentsRepo.listTrustReportsByIncident(ctx.orgId, incidentId);
    },

    async patchDetail(ctx, incidentId, rawPartial) {
      const partial = patchIncidentDetailInputSchema.parse(rawPartial);
      const nowIso = clock.now().toISOString();

      await dbClient.withTransaction(async () => {
        const existing = await incidentsRepo.getIncidentById(
          ctx.orgId,
          incidentId,
        );
        if (!existing) {
          throw new NotFoundError(
            `Incident ${incidentId} not found in organization`,
          );
        }

        const nextDetail = { ...existing.detail };
        const persistedTypes: string[] = [];

        if (partial.digest) {
          nextDetail.digest = partial.digest;
          persistedTypes.push("advisory_digest");
          await incidentsRepo.createWorkArtifact(ctx, {
            assignmentId: existing.assignmentId,
            sessionId: existing.sessionId,
            artifactType: "advisory_digest",
            uriOrPath: `incident://${incidentId}/advisory_digest`,
            checksum: sha256Json(partial.digest),
            provenance: {
              incidentId,
              artifactType: "advisory_digest",
              data: partial.digest,
            },
            nowIso,
          });
        }

        if (partial.exposure) {
          nextDetail.exposure = partial.exposure;
          persistedTypes.push("exposure_report");
          await incidentsRepo.createWorkArtifact(ctx, {
            assignmentId: existing.assignmentId,
            sessionId: existing.sessionId,
            artifactType: "exposure_report",
            uriOrPath: `incident://${incidentId}/exposure_report`,
            checksum: sha256Json(partial.exposure),
            provenance: {
              incidentId,
              artifactType: "exposure_report",
              data: partial.exposure,
            },
            nowIso,
          });
        }

        if (partial.reachability) {
          nextDetail.reachability = partial.reachability;
          persistedTypes.push("reachability_report");
          await incidentsRepo.createWorkArtifact(ctx, {
            assignmentId: existing.assignmentId,
            sessionId: existing.sessionId,
            artifactType: "reachability_report",
            uriOrPath: `incident://${incidentId}/reachability_report`,
            checksum: sha256Json(partial.reachability),
            provenance: {
              incidentId,
              artifactType: "reachability_report",
              data: partial.reachability,
            },
            nowIso,
          });
        }

        if (partial.oracle) {
          const oracle = partial.oracle;
          const recomputed = createHash("sha256")
            .update(oracle.script, "utf-8")
            .digest("hex");
          if (recomputed !== oracle.scriptSha256) {
            throw new ValidationError(
              `Oracle for finding ${oracle.findingId} rejected: scriptSha256 does not match script`,
            );
          }
          const priorOracles = nextDetail.oracles ?? [];
          if (priorOracles.some((o) => o.findingId === oracle.findingId)) {
            throw new ConflictError(
              `Impact oracle for finding ${oracle.findingId} is already frozen and cannot be replaced`,
            );
          }
          nextDetail.oracles = [...priorOracles, oracle];
          persistedTypes.push("frozen_impact_oracle");
          await incidentsRepo.createWorkArtifact(ctx, {
            assignmentId: existing.assignmentId,
            sessionId: existing.sessionId,
            artifactType: "frozen_impact_oracle",
            uriOrPath: `incident://${incidentId}/oracles/${partial.oracle.findingId}`,
            checksum: partial.oracle.scriptSha256,
            provenance: {
              incidentId,
              artifactType: "frozen_impact_oracle",
              data: partial.oracle,
            },
            nowIso,
          });
        }

        if (partial.winningExploit) {
          const winning = partial.winningExploit;
          const prior = nextDetail.winningExploits ?? [];
          if (
            prior.some(
              (p) => p.findingId === winning.findingId && p.exploit.id === winning.exploit.id,
            )
          ) {
            throw new ConflictError(
              `Winning exploit ${winning.exploit.id} for finding ${winning.findingId} is already recorded`,
            );
          }
          // detail.winningExploits keeps the scenario byte-exact: the patch regression replay must
          // send exactly what confirmed the exploit. The artifact copy is a display/provenance
          // record, so it is redacted; HTTP responses are redacted at the route boundary.
          nextDetail.winningExploits = [...prior, winning];
          persistedTypes.push("winning_exploit");
          const displayCopy = redactor.redactObject(winning);
          await incidentsRepo.createWorkArtifact(ctx, {
            assignmentId: existing.assignmentId,
            sessionId: existing.sessionId,
            artifactType: "winning_exploit",
            uriOrPath: `incident://${incidentId}/winning_exploits/${winning.findingId}/${winning.exploit.id}`,
            checksum: sha256Json(winning),
            provenance: {
              incidentId,
              artifactType: "winning_exploit",
              data: displayCopy,
            },
            nowIso,
          });
        }

        if (partial.hypothesis) {
          nextDetail.hypothesis = partial.hypothesis;
        }
        if (partial.campaignCandidate) {
          nextDetail.campaignCandidate = partial.campaignCandidate;
        }
        if (partial.tt77SeverityRef !== undefined) {
          nextDetail.tt77SeverityRef = partial.tt77SeverityRef;
        }
        if (partial.huntSummary !== undefined) {
          nextDetail.huntSummary = partial.huntSummary;
        }

        await incidentsRepo.updateIncidentDetail(ctx, {
          incidentId,
          title: partial.title,
          severity: partial.severity ?? partial.digest?.severity ?? partial.hypothesis?.severity,
          containmentMode: partial.containmentMode,
          containmentNote: partial.containmentNote,
          detail: nextDetail,
          nowIso,
        });

        await auditRepo.append(ctx, {
          action: "incident.detail_patched",
          targetType: "security_incident",
          targetId: incidentId,
          outcome: "success",
          evidence: { persistedArtifacts: persistedTypes },
        });
      });

      return service.get(ctx, incidentId);
    },
  };
  return service;
}
