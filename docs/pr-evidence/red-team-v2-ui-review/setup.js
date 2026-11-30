// Browser-only, synthetic fixtures. Read by capture.mjs and executed through Playwright MCP.
async (page) => {
const errors = [], warnings = [], requests = [], mutations = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); if (message.type() === 'warning') warnings.push(message.text()); });
await page.addInitScript(() => localStorage.setItem('antflow-auth-token-v1', 'synthetic-ui-review-not-a-real-token'));
const now = '2026-11-30T10:00:00.000Z';
const target = { targetId: 'target-1', displayName: 'Service One', repoRef: 'https://example.invalid/repo', baseBranch: 'develop', language: 'node_ts', defaultSkillPacks: [], ecosystems: ['npm'], source: 'git', graphStats: { entrypoints: 2, sinks: 1, crossServiceLinksCount: 0 } };
const target2 = { ...target, targetId: 'target-2', displayName: 'Service Two' };
const cell = { cellId: 'c1', outcome: 'probed_negative', agent: 'authz-prober', evidence: 'Authenticated cross-user request rejected by the application.', candidateId: null, recordedAt: now };
const campaign = (id, status, kind = 'audit') => ({ id, orgId: 'org-1', targetId: 'target-1', sessionId: 'audit-1', kind, status, budgetStepsUsed: 25, budgetStepsMax: 400, createdAt: now, updatedAt: now, closedAt: status === 'running' ? null : now, playbookRuns: [{ playbookId: 'api1-bola', playbookVersion: 1, status: status === 'running' ? 'running' : 'done', cellsGenerated: 2, cellsRun: 2, cellResults: [cell, { ...cell, cellId: 'c2', ...(status === 'closed_inconclusive' ? { outcome: 'blocked', evidence: 'Could not acquire the required test identity.' } : status === 'closed_confirmed' ? { outcome: 'candidate_submitted', candidateId: 'candidate-1', evidence: 'Cross-user record access was submitted as candidate-1 for independent judgment.' } : {}) }] }] });
const campaigns = [campaign('campaign-confirmed', 'closed_confirmed'), campaign('campaign-clean', 'closed_clean', 'advisory'), campaign('campaign-inconclusive', 'closed_inconclusive'), campaign('campaign-running', 'running', 'runtime')];
const entry = (id, authorAgent, kind, body) => ({ id, campaignId: 'campaign-confirmed', authorAgent, kind, body, relatedPlaybookId: 'api1-bola', createdAt: now });
const entries = [entry('entry-1', 'orchestrator', 'note', 'Agent run: authz-prober (review-model) — 3 step(s), stopped: finished, tokens 123 in / 45 out.\nTool calls: read_file_slice×2.\nRefused or failed calls: 1\nSummary: Cross-user object access investigated.'), entry('entry-2', 'identity-provisioner', 'note', 'Registered {{principal:test_user}} in the isolated sandbox.'), entry('entry-3', 'threat-modeler', 'hypothesis', 'CWE-639: object ownership may not be checked on the record route.'), entry('entry-4', 'orchestrator', 'note', 'Scope report\nTouched: GET /records/:id\nUntested: POST /records\nThis fixture is synthetic browser test data.')];
const candidate = { id: 'candidate-1', campaignId: 'campaign-confirmed', playbookId: 'api1-bola', submittedByAgent: 'authz-prober', title: 'Cross-user record access', vulnClass: 'BOLA', severity: 'HIGH', confidence: 'lower', status: 'confirmed', rejectionReason: null, incidentId: 'incident-1', submittedAt: now, resolvedAt: now, controls: [{ id: 'owner', description: 'Use the legitimate owner', derivation: 'owner_principal' }, { id: 'anonymous', description: 'Remove authentication', derivation: 'anonymous_principal' }] };
if (!campaigns.find(item => item.id === candidate.campaignId)?.playbookRuns.some(run => run.cellResults.some(result => result.candidateId === candidate.id && result.outcome === 'candidate_submitted'))) throw new Error('Synthetic candidate/coverage fixture mismatch');
const workers = ['Red Team Operator', 'Recon & Threat Modeler', 'Blue Team Engineer'].map((roleTitle, index) => ({ id: `worker-${index}`, orgId: 'org-1', displayName: roleTitle, roleTitle, department: 'Security', summary: 'Accountable security worker', accentColor: 'pink', accountableHumanId: 'reviewer-1', lifecycleState: 'active', activeJdVersionId: null, runtimeBindingRef: null, version: 1, createdBy: 'reviewer-1', updatedBy: 'reviewer-1', createdAt: now, updatedAt: now }));
const incident = { id: 'incident-1', orgId: 'org-1', source: 'audit', targetId: 'target-1', advisoryId: null, assignmentId: 'assignment-1', sessionId: 'session-1', accountableHumanId: 'reviewer-1', status: 'awaiting_approval', severity: 'HIGH', title: 'Confirmed record access issue', updatedAt: now, closedAt: null, detail: { campaignCandidate: { campaignId: 'campaign-confirmed', candidateId: 'candidate-1' } } };
let mode = 'normal';
await page.route('**/api/v1/**', async route => {
  const request = route.request(), path = new URL(request.url()).pathname.replace('/api/v1', '');
  requests.push(path);
  if (request.method() !== 'GET') { mutations.push(path); return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Mutations forbidden in UI review' } }) }); }
  let body = { workers: [], incidents: [], actions: [], approvals: [], notifications: [], auditRuns: [], targets: [], skillPacks: [], principals: [], departments: [], providers: [], capabilityCatalog: [], grants: [], metrics: {}, bulletins: [], curatedPresets: [], pollRuns: [], advisories: [], clusters: [] };
  if (path === '/auth/status') body = { hasAccounts: true };
  if (path === '/auth/me') body = { session: { sessionId: 'review-session', organization: { id: 'org-1', name: 'AntFlow · Synthetic UI Review', slug: 'ui-review', createdAt: now }, principal: { id: 'reviewer-1', orgId: 'org-1', displayName: 'UI Reviewer', email: 'reviewer@example.invalid', initials: 'UR', roles: page.uiReviewRoles ?? ['org_admin'], authSource: 'local_session' } } };
  if (path === '/security/runtime-status') body = { watchdog: { enabled: false, intervalMs: 900000, inFlight: false, lastTick: null }, anomaly: { enabled: false, windowSeconds: 120 }, auditScheduler: { enabled: false, scheduledHour: 2 }, gateway: { port: 0, listening: false, servingTargetsCount: 0 }, sandbox: { enabled: false }, notifications: { inApp: true, slackConfigured: false }, demoEnabled: false };
  if (path === '/workers') body = { workers };
  if (path === '/workers/principals') body = { principals: [] };
  if (path.startsWith('/workers/worker-')) body = { worker: workers.find(worker => path.endsWith(worker.id)), activeJd: null, jdVersions: [], grants: [], accountableHuman: null };
  if (path === '/security/targets') body = { targets: [target, target2].map(item => ({ ...item, id: item.targetId, name: item.displayName })), skillPacks: [] };
  if (path === '/security/watchdog/coverage') body = { targets: [], totals: { targetsCount: 0, healthyTargetsCount: 0, prodPackagesCount: 0, devPackagesCount: 0, queuedAssessmentsCount: 0 } };
  if (path === '/security/watchdog/config') body = { config: { orgId: 'org-1', enabled: false, paused: true, osvEnabled: false, threatIntelEnabled: false, gitSyncEnabled: false, intervalMinutes: 15, minSeverity: 'HIGH', maxCampaignsPerTick: 1, lastTickAt: null, nextTickAt: null, updatedAt: now, updatedBy: 'reviewer-1', inFlight: false } };
  if (path.endsWith('/audit-schedule')) body = { auditSchedule: 'off' };
  if (path === '/security/targets/target-1/campaigns') body = { campaigns: mode === 'empty' ? [] : campaigns };
  if (path === '/security/targets/target-2/campaigns') {
    if (mode === 'partial' || mode === 'unavailable') return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Fixture endpoint unavailable' } }) });
    body = { campaigns: [] };
  }
  if (path === '/security/targets/target-1/campaigns' && mode === 'unavailable') return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  if (path.startsWith('/security/campaigns/')) {
    const record = campaigns.find(item => path.endsWith(item.id));
    body = { campaign: record, entries: record?.id === 'campaign-confirmed' ? entries : [], candidates: record?.id === 'campaign-confirmed' ? [candidate] : [] };
  }
  if (path === '/security/incidents/incident-1') body = { incident };
  if (path === '/security/incidents/incident-1/cost') body = { incidentId: 'incident-1', totals: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0, sandboxRuns: 0, sandboxMs: 0 }, byRole: [], records: [] };
  if (path.endsWith('/events')) return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': synthetic review stream\n\n' });
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
});

page.uiCapture = { errors, warnings, requests, mutations };
await page.goto('http://127.0.0.1:4491');
await page.getByRole('navigation', { name: 'Office campaign activity' }).getByRole('button', { name: 'Campaigns', exact: true }).click();
await page.getByRole('heading', { name: 'Campaigns', exact: true }).waitFor();
await page.getByRole('button', { name: 'Service One', exact: true }).first().waitFor();
return { fixture: 'Synthetic auth and intercepted API data only', viewport: page.viewportSize(), title: await page.title() };
}
