import type { IncidentPipelineStep } from './incidentPipeline';
import { loadPublicVariants } from '../../workforce/roles/arbiter/variants';
import type { ContainmentService } from '../../shield/containment/containment.service';
import { deriveSignatureRule, SignatureUnavailableError } from '../../shield/containment/signature';

/**
 * Level 1 right after the exploit is confirmed: derive a deterministic block rule from Red's
 * round-0 exploit and propose it. The rule reaches the gateway only after a human approves it.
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

      // The vulnClass comes from the confirmed finding, so advisory and hypothesis incidents both qualify.
      const winning = (incident.detail.winningExploits ?? []).find((w) => w.round === 0);
      const finding = winning
        ? (await incidents.get(ctx, incident.id)).findings.find((f) => f.findingKey === winning.findingId)
        : undefined;
      if (!winning || !finding) {
        await incidents.patchDetail(ctx, incident.id, { containmentNote: 'No confirmed exploit to derive a containment rule from' });
        return { kind: 'continue' };
      }
      try {
        const rule = deriveSignatureRule({
          exploit: winning.exploit,
          publicVariants: loadPublicVariants(finding.vulnClass),
          vulnClass: finding.vulnClass,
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
