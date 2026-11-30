import { campaignDetailReadSchema, type CampaignDetailRead, type CampaignStatus } from '../model/campaignReadModel';

/** Explicit opt-in examples only; never published into real Campaign/Incident/worker stores. */
export function createRedTeamPreview(): CampaignDetailRead[] {
  const stamp = '2026-11-30T10:00:00.000Z';
  return ([
    ['sample-confirmed', 'closed_confirmed'],
    ['sample-inconclusive', 'closed_inconclusive'],
    ['sample-clean', 'closed_clean'],
  ] satisfies [string, CampaignStatus][]).map(([id, status]) => {
    const confirmed = status === 'closed_confirmed';
    const blocked = status === 'closed_inconclusive';
    const result = {
      campaign: {
        id, orgId: 'synthetic-preview-only', targetId: 'sample-service', sessionId: `session-${id}`,
        kind: 'audit', status, budgetStepsUsed: 45, budgetStepsMax: 400,
        createdAt: stamp, updatedAt: stamp, closedAt: stamp,
        playbookRuns: [{
          playbookId: 'api1-bola', playbookVersion: 1, status: 'done', cellsGenerated: 2, cellsRun: 2,
          cellResults: [
            { cellId: 'c1', outcome: 'probed_negative', agent: 'authz-prober', evidence: 'Synthetic example: a cross-principal request was denied.', candidateId: null, recordedAt: stamp },
            { cellId: 'c2', outcome: blocked ? 'blocked' : confirmed ? 'candidate_submitted' : 'probed_negative', agent: 'authz-prober', evidence: blocked ? 'Synthetic example: no suitable sandbox identity was acquired.' : confirmed ? 'Synthetic example: suspected cross-principal access was submitted for judgment.' : 'Synthetic example: the attempted access was denied.', candidateId: confirmed ? 'sample-candidate' : null, recordedAt: stamp },
          ],
        }],
      },
      entries: [
        { id: `${id}-digest`, campaignId: id, authorAgent: 'orchestrator', kind: 'note', body: 'Agent run: authz-prober (sample-model) — 8 step(s), stopped: finished, tokens 1200 in / 320 out.\nTool calls: read_file_slice×2, sandbox_http_probe×3.\nSummary: Synthetic run digest only. No model or HTTP attack was executed.', relatedPlaybookId: 'api1-bola', createdAt: stamp },
        { id: `${id}-identity`, campaignId: id, authorAgent: 'identity-provisioner', kind: 'note', body: 'Synthetic identity placeholder: {{principal:sample_attacker}}. No credentials are present.', relatedPlaybookId: null, createdAt: stamp },
        { id: `${id}-hypothesis`, campaignId: id, authorAgent: 'threat-modeler', kind: 'hypothesis', body: 'Synthetic CWE-639 hypothesis: verify ownership on GET /records/:id. This is not a real finding.', relatedPlaybookId: 'api1-bola', createdAt: stamp },
        { id: `${id}-scope`, campaignId: id, authorAgent: 'orchestrator', kind: 'note', body: `Scope report\nSynthetic preview only.\nExample touched route: GET /records/:id\nExample untested route: POST /records\n${blocked ? 'Missing test identity prevented a conclusive result.' : 'No safety or benchmark claim can be drawn from sample data.'}`, relatedPlaybookId: null, createdAt: stamp },
      ],
      candidates: confirmed ? [{
        id: 'sample-candidate', campaignId: id, playbookId: 'api1-bola', submittedByAgent: 'authz-prober',
        title: 'Synthetic cross-user record access', vulnClass: 'BOLA', severity: 'HIGH', confidence: 'lower',
        status: 'confirmed', rejectionReason: null, incidentId: 'sample-incident-not-real', submittedAt: stamp, resolvedAt: stamp,
        controls: [
          { id: 'owner', description: 'Example request by the legitimate owner', derivation: 'owner_principal' },
          { id: 'anonymous', description: 'Example request without authentication', derivation: 'anonymous_principal' },
        ],
      }] : [],
    };
    return campaignDetailReadSchema.parse(result);
  });
}
