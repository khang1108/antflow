import { pathToFileURL } from 'node:url';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
const cwd = process.cwd();
const sdkRoot = process.env.MCP_SDK_ESM_ROOT;
const mcpCli = process.env.PLAYWRIGHT_MCP_CLI;
const chromium = process.env.PLAYWRIGHT_CHROMIUM;
if (!sdkRoot || !mcpCli || !chromium) {
  throw new Error('Set MCP_SDK_ESM_ROOT, PLAYWRIGHT_MCP_CLI and PLAYWRIGHT_CHROMIUM to installed local tools.');
}
const { Client } = await import(pathToFileURL(`${sdkRoot}/client/index.js`).href);
const { StdioClientTransport } = await import(pathToFileURL(`${sdkRoot}/client/stdio.js`).href);
const { default: ts } = await import(pathToFileURL(`${cwd}/frontend/node_modules/typescript/lib/typescript.js`).href);
const evidence = 'docs/pr-evidence/overview-issue34';
mkdirSync(evidence, { recursive: true });
const source = readFileSync('frontend/src/features/overview/overviewTelemetry.test.ts', 'utf8');
const fixtureFunction = source.slice(source.indexOf('function makeSampleDashboard('), source.indexOf("describe('Telemetry Dashboard Wire Contract"));
const js = ts.transpileModule(`${fixtureFunction}\nreturn makeSampleDashboard();`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
const fixture = new Function(js)();
// All account and metric data below is synthetic; no backend or real credentials are used.
fixture.targets[0].displayName = 'Example Service';
fixture.activeDefenses.containmentShields = [];
fixture.activeDefenses.pendingApprovals[0].expiresAt = '2099-01-01T00:00:00.000Z';
fixture.recentOperations = [];
fixture.alerts = { pendingApprovalsCount: 1, pendingContainmentCount: 0, expiringContainmentCount: 0, escalatedIncidentsCount: 0, activeRolloutsCount: 0 };
const session = {
  sessionId: 'synthetic-ui-review',
  organization: { id: 'ui-review-org', name: 'UI Review (Synthetic)', slug: 'ui-review', createdAt: '2026-11-30T00:00:00.000Z' },
  principal: { id: 'ui-review-user', orgId: 'ui-review-org', displayName: 'Demo Reviewer', email: 'reviewer@example.invalid', initials: 'DR', roles: ['org_admin'], authSource: 'local_session' },
};
const transport = new StdioClientTransport({ command: process.execPath, args: [
  mcpCli,
  '--headless', '--isolated', '--no-sandbox', '--ignore-roots',
  '--executable-path', chromium,
  '--viewport-size', '1440x900', '--image-responses', 'omit', '--output-dir', `${cwd}/${evidence}`,
], stderr: 'pipe' });
const client = new Client({ name: 'antflow-issue34-review', version: '1.0.0' });
const transcript = [];
async function run(label, code) {
  const result = await client.callTool({ name: 'browser_run_code_unsafe', arguments: { code } });
  const text = result.content?.filter(x => x.type === 'text').map(x => x.text).join('\n') ?? '';
  transcript.push({ label, output: text, isError: !!result.isError });
  writeFileSync(`${evidence}/mcp-results.json`, JSON.stringify(transcript, null, 2) + '\n');
  console.log(label, text);
  if (result.isError) throw new Error(`Playwright MCP failed: ${label}`);
}
try {
  await client.connect(transport);
  const listed = await client.listTools();
  console.log('MCP tools available:', listed.tools.map(t => t.name).join(', '));
  await run('Setup isolated synthetic API routes and open Overview', `async (page) => {
    const data = ${JSON.stringify(fixture)};
    const session = ${JSON.stringify(session)};
    page.qa34 = { requests: [], errors: [], expectedNetworkErrors: [], mutations: [], mode: 'review', data };
    page.on('pageerror', e => page.qa34.errors.push(e.message));
    page.on('console', m => {
      if (m.type() !== 'error') return;
      if (m.text().includes('503 (Service Unavailable)') && m.location().url.includes('/security/telemetry/dashboard')) {
        page.qa34.expectedNetworkErrors.push(m.text());
      } else page.qa34.errors.push(m.text());
    });
    await page.context().addInitScript(() => localStorage.setItem('antflow-auth-token-v1', 'synthetic-ui-only'));
    await page.route('**/api/**', async route => {
      const req = route.request(); const url = new URL(req.url());
      page.qa34.requests.push({ method: req.method(), path: url.pathname, query: url.search });
      if (req.method() !== 'GET') { page.qa34.mutations.push(url.pathname); return route.abort(); }
      let body;
      if (url.pathname.endsWith('/auth/status')) body = { hasAccounts: true };
      else if (url.pathname.endsWith('/auth/me')) body = { session };
      else if (url.pathname.endsWith('/workers')) body = { workers: [] };
      else if (url.pathname.endsWith('/workers/principals')) body = { principals: [session.principal] };
      else if (url.pathname.endsWith('/security/notifications')) body = { notifications: [] };
      else if (url.pathname.endsWith('/security/approvals')) body = { approvals: [] };
      else if (url.pathname.endsWith('/security/containment/pending')) body = { actions: [] };
      else if (url.pathname.endsWith('/security/incidents')) body = { incidents: [] };
      else if (url.pathname.endsWith('/security/audits')) body = { auditRuns: [] };
      else if (url.pathname.endsWith('/security/monitoring/detections')) body = { detections: [] };
      else if (url.pathname.endsWith('/security/monitoring/anomalies')) body = { clusters: [] };
      else if (url.pathname.endsWith('/security/runtime-status')) body = { watchdog: { enabled: false, inFlight: false }, anomaly: { enabled: false }, auditScheduler: { enabled: false }, gateway: { listening: false, port: 4330, servingTargetsCount: 0 }, sandbox: { enabled: true }, notifications: { inApp: true, slackConfigured: false }, demoEnabled: false };
      else if (url.pathname.endsWith('/security/telemetry/dashboard')) {
        if (page.qa34.mode === 'error') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Synthetic telemetry outage' } }) });
        body = structuredClone(data);
        body.window = url.searchParams.get('window') || '24h';
        body.selectedTargetId = url.searchParams.get('targetId');
        if (page.qa34.mode === 'clear') { body.activeDefenses.pendingApprovals = []; body.alerts.pendingApprovalsCount = 0; }
      } else throw new Error('Unexpected API path: ' + url.pathname);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto('http://127.0.0.1:4484/');
    const overviewNav = page.locator('button[aria-label="Overview"]');
    await overviewNav.focus();
    await overviewNav.press('Enter');
    await page.getByText('1 item needs review.', { exact: true }).waitFor();
    return { title: await page.title(), fixture: 'Synthetic frontend-only data', viewport: page.viewportSize() };
  }`);
  await run('Verify concise labels, controls, pending state and capture desktop', `async (page) => {
    await page.getByRole('button', { name: 'Refresh telemetry' }).focus();
    await page.mouse.move(1200, 50);
    await page.locator('.af-dock-root[data-expanded="false"]').waitFor();
    await page.locator('.af-dock-clip').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const text = await page.locator('body').innerText();
    for (const removed of ['Live subsystem posture', 'Live · 5s', 'Defense Posture Insights', 'Security Traffic & Interception', 'Legitimate flow, blocked threats, and defense milestones over time']) {
      if (text.includes(removed)) throw new Error('Unexpected legacy text: ' + removed);
    }
    if (/\\bM[1-8]\\b/.test(text)) throw new Error('Visible internal metric ID');
    await page.getByRole('heading', { name: 'Security Traffic', exact: true }).waitFor();
    await page.getByText('Requests and attacks over time.', { exact: true }).waitFor();
    const banner = page.getByRole('region', { name: 'Workspace overview banner' });
    const bannerText = await banner.innerText();
    for (const name of ['Gateway', 'Watchdog', 'Anomaly', 'Sandbox']) if (bannerText.includes(name)) throw new Error('Subsystem badge retained: ' + name);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 0) throw new Error('Horizontal overflow: ' + overflow);
    await page.screenshot({ path: '${cwd}/${evidence}/01-overview-desktop.png', fullPage: true });
    return { conciseChart: true, subsystemBadgesRemoved: true, metricIdsRemoved: true, liveBadgeRemoved: true, pendingReview: true, horizontalOverflowPx: overflow };
  }`);
  await run('Verify manual refresh, target/time filters and retained automatic polling', `async (page) => {
    const calls = () => page.qa34.requests.filter(r => r.path.endsWith('/telemetry/dashboard'));
    const before = calls().length;
    await page.getByRole('button', { name: 'Refresh telemetry' }).click();
    await page.waitForFunction(n => performance.getEntriesByType('resource').filter(r => r.name.includes('/telemetry/dashboard')).length > n, before);
    await page.getByLabel('Filter telemetry by target').selectOption('finledger-pay');
    await Promise.all([
      page.waitForResponse(r => r.url().includes('/telemetry/dashboard?window=1h&targetId=finledger-pay')),
      page.getByLabel('Chart time window').selectOption('1h'),
    ]);
    const beforePoll = calls().length;
    await page.waitForResponse(r => r.url().includes('/telemetry/dashboard?window=1h&targetId=finledger-pay'), { timeout: 8000 });
    if (calls().length <= beforePoll) throw new Error('No automatic poll');
    await page.screenshot({ path: '${cwd}/${evidence}/02-filtered-traffic.png', fullPage: true });
    return { manualRefresh: true, targetFilter: true, timeFilter: true, automaticPollRetained: true, telemetryRequests: calls() };
  }`);
  await run('Verify clear review state and telemetry failure notice', `async (page) => {
    page.qa34.mode = 'clear';
    await page.getByRole('button', { name: 'Refresh telemetry' }).click();
    await page.getByText('No pending reviews.', { exact: true }).waitFor();
    await page.screenshot({ path: '${cwd}/${evidence}/03-clear-review-state.png', fullPage: true });
    page.qa34.mode = 'error';
    await page.getByRole('button', { name: 'Refresh telemetry' }).click();
    await page.getByText('Telemetry feed unavailable', { exact: true }).waitFor();
    await page.screenshot({ path: '${cwd}/${evidence}/04-telemetry-unavailable.png', fullPage: true });
    page.qa34.mode = 'review';
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByText('1 item needs review.', { exact: true }).waitFor();
    return { clearState: true, failureNotice: true, retry: true };
  }`);
  await run('Verify view tabs and final console/network boundary', `async (page) => {
    await page.getByRole('tab', { name: 'Gateway & Canary', exact: true }).click();
    await page.getByRole('tabpanel').waitFor();
    await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
    await page.getByRole('heading', { name: 'Security Traffic', exact: true }).waitFor();
    if (page.qa34.errors.length) throw new Error('Browser errors: ' + JSON.stringify(page.qa34.errors));
    if (page.qa34.mutations.length) throw new Error('Unexpected API mutation');
    return { tabsPreserved: true, unexpectedErrors: page.qa34.errors, expectedHttp503ConsoleErrors: page.qa34.expectedNetworkErrors, mutationRequests: page.qa34.mutations, fixtureOnly: true };
  }`);
} finally { await client.close(); }
