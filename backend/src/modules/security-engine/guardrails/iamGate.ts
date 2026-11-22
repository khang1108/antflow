import { ForbiddenError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import type { AuditRepository } from '../../../repositories/auditRepository';
import type { CapabilityGrantRepository } from '../../../repositories/capabilityGrantRepository';
import { evaluateWorkerGrantDecision } from '../../workers/workers.capabilities';

export interface IamGateDeps {
  orgId: string;
  workerId: string;
  correlationId: string;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
}

export interface IamGateParams {
  actionScope: string;
  resourceScope: string;
  targetType: string;
  targetId: string;
}

/**
 * Worker-first IAM gate: reads effective grants (deny precedence preserved via
 * `listEffectiveByWorker`), audits both the success and the denial, and throws
 * ForbiddenError on anything other than an explicit allow.
 */
export async function enforceWorkerGate(deps: IamGateDeps, params: IamGateParams): Promise<void> {
  const nowIso = deps.clock.now().toISOString();
  const ctx = { orgId: deps.orgId, actorId: deps.workerId, correlationId: deps.correlationId };
  const grants = await deps.capabilityGrantRepository.listEffectiveByWorker(
    deps.orgId,
    deps.workerId,
    nowIso,
  );
  const decision = evaluateWorkerGrantDecision(grants, params.actionScope, params.resourceScope, nowIso);

  if (decision === 'allow') {
    await deps.auditRepository.append(ctx, {
      workerId: deps.workerId,
      action: params.actionScope,
      targetType: params.targetType,
      targetId: params.targetId,
      outcome: 'success',
    });
    return;
  }

  await deps.auditRepository.append(ctx, {
    workerId: deps.workerId,
    action: params.actionScope,
    targetType: params.targetType,
    targetId: params.targetId,
    outcome: 'denied',
    evidence: { decision, resourceScope: params.resourceScope },
  });
  throw new ForbiddenError(
    `Worker '${deps.workerId}' is '${decision}' for action '${params.actionScope}' on '${params.resourceScope}'`,
  );
}
