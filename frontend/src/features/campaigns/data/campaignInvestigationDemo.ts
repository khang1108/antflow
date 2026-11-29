import type { CampaignRecord } from '../model/campaignWorkspace';

// Synthetic investigation history. Record positions refer only to this local demo stream.
export const DEMO_INVESTIGATION = {
  tier: 'T1',
  coverage: [
    { id: 'api1-bola', version: 'demo-1', recordedAt: 0, applicability: 'applicable', reason: 'Sample object routes accept principal context.', results: [
      { recordedAt: 0, result: 'not_run', reason: 'Waiting for ownership checks.', evidenceIds: [] },
      { recordedAt: 6, result: 'passed', reason: 'Sample investigation finished with one recorded confirmation.', evidenceIds: ['demo-control'] },
    ] },
    { id: 'api5-bfla', version: 'demo-1', recordedAt: 0, applicability: 'applicable', reason: 'Sample privileged operation exists.', results: [
      { recordedAt: 4, result: 'incomplete', reason: 'Some role combinations have not run.', evidenceIds: [] },
    ] },
    { id: 'api3-bopla', version: 'demo-1', recordedAt: 0, applicability: 'not_applicable', reason: 'The supplied sample surface has no writable object properties.', results: [] },
    { id: 'api6-flow-race', version: 'demo-1', recordedAt: 0, applicability: 'applicable', reason: 'Concurrent state transitions require investigation.', results: [
      { recordedAt: 5, result: 'incomplete', reason: 'One candidate disproved; remaining transition matrix untested.', evidenceIds: [] },
    ] },
    { id: 'api2-broken-auth', version: 'demo-1', recordedAt: 0, applicability: 'unknown', reason: 'Authentication inventory has not been supplied.', results: [] },
    { id: 'advisory-verify', version: 'demo-1', recordedAt: 0, applicability: 'not_applicable', reason: 'This sample is an audit, not an advisory review.', results: [] },
  ],
  tasks: [
    { id: 'map-routes', purpose: 'Inventory sample object routes', createdAt: 1, sessionIds: ['surface'], observationIds: ['route-observation'], candidateIds: [], updates: [
      { recordedAt: 1, state: 'running', summary: 'Collecting authorized route inventory.' },
      { recordedAt: 3, state: 'completed', summary: 'Route observation published.' },
    ] },
    { id: 'ownership', purpose: 'Investigate object ownership boundaries', createdAt: 2, sessionIds: ['authz', 'exploit'], observationIds: ['route-observation'], candidateIds: ['demo-candidate-object-access'], updates: [
      { recordedAt: 2, state: 'running', summary: 'Awaiting a recorded route observation.' },
      { recordedAt: 5, state: 'waiting', summary: 'Independent verifier processing the candidate.' },
    ] },
    { id: 'concurrency', purpose: 'Investigate transition ordering', createdAt: 3, sessionIds: ['race'], observationIds: ['route-observation'], candidateIds: ['demo-candidate-transition'], updates: [
      { recordedAt: 3, state: 'running', summary: 'Sample state transition probe.' },
      { recordedAt: 5, state: 'completed', summary: 'Control disproved this candidate, not the entire playbook.' },
    ] },
  ],
  observations: [
    { id: 'route-observation', publishedAt: 2, publisherSessionId: 'surface', summary: 'An object route accepts an object reference and synthetic principal context.', evidenceIds: ['demo-route-inventory'], consumers: [
      { recordedAt: 3, sessionId: 'authz', taskId: 'ownership' },
      { recordedAt: 4, sessionId: 'race', taskId: 'concurrency' },
    ] },
    { id: 'unconsumed-observation', publishedAt: 4, publisherSessionId: 'surface', summary: 'A secondary route needs separate inventory.', evidenceIds: ['demo-missing-evidence'], consumers: [] },
  ],
  candidates: [
    { id: 'demo-candidate-object-access', title: 'Cross-account object access', vulnerabilityClass: 'Object authorization', discoveredAt: 4, playbookIds: ['api1-bola'], taskIds: ['ownership'], sessionIds: ['authz', 'exploit'], attemptIds: ['object-first', 'object-second'], verifierRunIds: ['object-verifier'], updates: [
      { recordedAt: 4, state: 'exploring', summary: 'Candidate only; not confirmation.' },
      { recordedAt: 5, state: 'awaiting_verifier', summary: 'Clean verifier requested.' },
      { recordedAt: 6, state: 'confirmed', summary: 'Synthetic Arbiter verdict recorded with independent control.' },
    ] },
    { id: 'demo-candidate-transition', title: 'Transition ordering hypothesis', vulnerabilityClass: 'State transition', discoveredAt: 3, playbookIds: ['api6-flow-race'], taskIds: ['concurrency'], sessionIds: ['race'], attemptIds: ['transition-first'], verifierRunIds: ['transition-verifier'], updates: [
      { recordedAt: 3, state: 'exploring', summary: 'Investigating transition order.' },
      { recordedAt: 5, state: 'ruled_out', summary: 'Independent control also triggered the check; candidate disproved.' },
    ] },
  ],
  attempts: [
    { id: 'object-first', candidateId: 'demo-candidate-object-access', sessionId: 'authz', startedAt: 4, kind: 'probe', result: { recordedAt: 4, outcome: 'failed', summary: 'Sample probe lacked a required precondition; a revised attempt followed.', evidenceIds: [] } },
    { id: 'object-second', candidateId: 'demo-candidate-object-access', sessionId: 'exploit', startedAt: 5, kind: 'exploit', result: { recordedAt: 6, outcome: 'submitted', summary: 'Synthetic candidate evidence submitted, independent of the earlier failure.', evidenceIds: ['demo-control'] } },
    { id: 'transition-first', candidateId: 'demo-candidate-transition', sessionId: 'race', startedAt: 3, kind: 'verification', result: { recordedAt: 5, outcome: 'disproved', summary: 'Control did not discriminate the alleged exploit.', evidenceIds: [] } },
  ],
  verifiers: [
    { id: 'object-verifier', candidateId: 'demo-candidate-object-access', startedAt: 5, instance: 'confirmation', reset: { recordedAt: 5, ref: 'demo-clean-reset-object' }, oracle: { recordedAt: 5, source: 'playbook', ref: 'api1-bola@demo-1', hash: 'Demo hash — not a real oracle digest', confidence: 'standard' }, checks: [
      { id: 'object-clean', kind: 'clean', label: 'Clean baseline', recordedAt: 5, outcome: 'false', independent: true, evidenceIds: [] },
      { id: 'object-exploit', kind: 'exploit', label: 'After exploit', recordedAt: 5, outcome: 'true', independent: false, evidenceIds: [] },
      { id: 'object-control', kind: 'control', label: 'Independent principal control', recordedAt: 6, outcome: 'false', independent: true, evidenceIds: ['demo-control'] },
    ], verdict: { recordedAt: 6, outcome: 'confirmed', reason: 'Recorded synthetic Arbiter decision, not a client-generated finding.', findingId: 'demo-finding-object' } },
    { id: 'transition-verifier', candidateId: 'demo-candidate-transition', startedAt: 3, instance: 'confirmation', reset: { recordedAt: 3, ref: 'demo-clean-reset-transition' }, oracle: { recordedAt: 3, source: 'red_authored', ref: 'demo-red-check', confidence: 'lower' }, checks: [
      { id: 'transition-clean', kind: 'clean', label: 'Clean baseline', recordedAt: 3, outcome: 'false', independent: true, evidenceIds: [] },
      { id: 'transition-exploit', kind: 'exploit', label: 'After probe', recordedAt: 4, outcome: 'true', independent: false, evidenceIds: [] },
      { id: 'transition-control', kind: 'control', label: 'Independent transition control', recordedAt: 5, outcome: 'true', independent: true, evidenceIds: [] },
    ], verdict: { recordedAt: 5, outcome: 'disproved', reason: 'Check triggers with an independent control too; not exploit evidence.' } },
  ],
  evidence: [
    { id: 'demo-route-inventory', label: 'Sample route inventory', availableAt: 2, summary: 'Authorized sample object route and synthetic principals; no real request trace.' },
    { id: 'demo-control', label: 'Sample independent control summary', availableAt: 6, summary: 'Synthetic verifier observed false for the independent control; no held-out payload.' },
  ],
} satisfies Pick<CampaignRecord, 'tier' | 'coverage' | 'tasks' | 'observations' | 'candidates' | 'attempts' | 'verifiers' | 'evidence'>;
