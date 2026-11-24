import type { IncidentPipelineStep } from '../../jobs/incidentPipeline';
import { loadPublicVariants } from '../security-engine/variants';
import type { ContainmentService } from './containment.service';
import { deriveSignatureRule, SignatureUnavailableError } from './signature';

/**
 * Level-1 autonomy right after the exploit is confirmed: derive a deterministic block rule from
 * Red's round-0 exploit and arm it on the gateway (or ask a human when no playbook allows it).
 * Never fails the incident: remediation proceeds with or without containment.
 */
export function createContainStep(deps: { containment: ContainmentService }): IncidentPipelineStep {
  return {
    name: 'contain',
    appliesTo: ['contained_remediating'],
    async run({ ctx, incident, incidents }) {
      // Once armed, lifted or expired, a re-run (e.g. escalated -> contained_remediating) leaves it alone.
      if (incident.containmentMode !== 'none') return { kind: 'continue' };
      const existing = await deps.containment.getForIncident(ctx, incident.id);
      if (existing.actions.length > 0) return { kind: 'continue' };

      const digest = incident.detail.digest;
      const winning = (incident.detail.winningExploits ?? []).find((w) => w.round === 0);
      if (!digest || !winning) {
        await incidents.patchDetail(ctx, incident.id, { containmentNote: 'No confirmed exploit to derive a containment rule from' });
        return { kind: 'continue' };
      }
      try {
        const rule = deriveSignatureRule({
          exploit: winning.exploit,
          publicVariants: loadPublicVariants(digest.vulnClass),
          vulnClass: digest.vulnClass,
        });
        await deps.containment.activate(ctx, { incidentId: incident.id, rule });
      } catch (error) {
        const reason = error instanceof SignatureUnavailableError ? error.message : 'Containment could not be armed';
        await incidents.patchDetail(ctx, incident.id, { containmentNote: `No containment: ${reason}`.slice(0, 500) });
        await incidents.emitEvent(ctx, incident.id, 'AUDIT_FAILED', { stage: 'contain', reason: reason.slice(0, 300) });
      }
      return { kind: 'continue' };
    },
  };
}
