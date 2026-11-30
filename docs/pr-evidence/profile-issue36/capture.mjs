import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const sdkRoot = process.env.MCP_SDK_ESM_ROOT;
const mcpCli = process.env.PLAYWRIGHT_MCP_CLI;
const chromium = process.env.PLAYWRIGHT_CHROMIUM;
const phase = process.env.REVIEW_PHASE ?? 'after';
if (!sdkRoot || !mcpCli || !chromium) {
  throw new Error('Set MCP_SDK_ESM_ROOT, PLAYWRIGHT_MCP_CLI and PLAYWRIGHT_CHROMIUM to installed local tools.');
}
const { Client } = await import(pathToFileURL(`${sdkRoot}/client/index.js`).href);
const { StdioClientTransport } = await import(pathToFileURL(`${sdkRoot}/client/stdio.js`).href);
const out = `${process.cwd()}/docs/pr-evidence/profile-issue36`;
mkdirSync(out, { recursive: true });

// Runs only inside Playwright MCP. Every API request is intercepted; no real credentials are used.
async function review(page, out, phase) {
  const errors = [], requests = [], checks = [], bounds = [];
  const session = {
    sessionId: 'synthetic-issue36',
    organization: { id: 'review-org', name: 'UI Review (Synthetic)', slug: 'ui-review', createdAt: '2026-11-30T00:00:00.000Z' },
    principal: { id: 'review-user', orgId: 'review-org', displayName: 'Demo Reviewer', email: 'reviewer@example.invalid', initials: 'DR', roles: ['org_admin'], authSource: 'local_session' },
  };
  function assert(value, message) { if (!value) throw new Error(message); }
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => localStorage.setItem('antflow-auth-token-v1', 'synthetic-ui-only'));
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    requests.push({ method: req.method(), path });
    let body;
    if (req.method() === 'POST' && path.endsWith('/auth/sign-out')) body = {};
    else if (req.method() !== 'GET') { errors.push('Unexpected mutation: ' + path); return route.abort(); }
    else if (path.endsWith('/auth/status')) body = { hasAccounts: true };
    else if (path.endsWith('/auth/me')) body = { session };
    else if (path.endsWith('/workers/principals')) body = { principals: [session.principal] };
    else if (path.endsWith('/workers')) body = { workers: [] };
    else if (path.endsWith('/notifications')) body = { notifications: [] };
    else if (path.endsWith('/approvals')) body = { approvals: [] };
    else if (path.endsWith('/containment/pending')) body = { actions: [] };
    else if (path.endsWith('/incidents')) body = { incidents: [] };
    else if (path.endsWith('/audits')) body = { auditRuns: [] };
    else if (path.endsWith('/runtime-status')) body = { watchdog: { enabled: false, inFlight: false }, anomaly: { enabled: false }, auditScheduler: { enabled: false }, gateway: { listening: false, port: 4330, servingTargetsCount: 0 }, sandbox: { enabled: true }, notifications: { inApp: true, slackConfigured: false }, demoEnabled: false };
    else if (path.endsWith('/llm/available-models')) body = { providers: [] };
    else { errors.push('Unexpected API: ' + path); body = {}; }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:4486/');
  const account = page.getByRole('button', { name: 'Account menu', exact: true });
  await account.click();
  const menu = page.getByRole('menu');
  await menu.waitFor();
  async function measure(label) {
    await menu.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    const box = await menu.boundingBox(), viewport = page.viewportSize();
    const result = { label, box, viewport, inside: !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height };
    bounds.push(result);
    return result;
  }
  const initial = await measure('desktop rail');
  if (phase !== 'before') assert(await page.getByRole('button', { name: 'Settings', exact: true }).count() === 0, 'Duplicate desktop Settings shortcut');
  if (phase === 'before') {
    await page.screenshot({ path: `${out}/00-before-profile.png`, fullPage: false });
    assert(!initial.inside, 'Baseline did not reproduce the offscreen profile menu');
    return { regressionReproduced: true, bounds, errors, requests, fixtureOnly: true };
  }
  assert(initial.inside, 'Desktop profile menu outside viewport: ' + JSON.stringify(initial));
  await page.getByRole('menuitem', { name: 'Log out', exact: true }).hover();
  await page.getByText('reviewer@example.invalid', { exact: true }).waitFor();
  await page.screenshot({ path: `${out}/01-profile-desktop.png`, fullPage: false });
  checks.push('Pointer opens rail profile; identity, Settings and Log out visible and reachable');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await account.focus();
  await account.press('Enter');
  await menu.waitFor();
  assert((await measure('keyboard opening')).inside, 'Keyboard-opened menu offscreen');
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  assert(await page.getByRole('button', { name: 'Sign out', exact: true }).count() === 0, 'Settings still contains Sign out');
  const clearLocalData = page.getByRole('button', { name: 'Clear local data', exact: true });
  await clearLocalData.focus();
  await page.mouse.move(1200, 100);
  await page.locator('header').getByRole('button', { name: 'Pin navigation dock open', exact: true }).click();
  await page.locator('aside').evaluate(el => Promise.all(el.parentElement.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished)));
  await page.screenshot({ path: `${out}/02-settings-desktop.png`, fullPage: false });
  checks.push('Escape dismisses; keyboard reopens; Settings action navigates; Settings logout removed');
  await account.click();
  await page.getByRole('heading', { name: 'Settings', exact: true }).click();
  await menu.waitFor({ state: 'hidden' });
  // The dock is pinned; move from the trigger into the menu to catch overlap/hit-testing regressions.
  await account.click();
  assert((await measure('pinned rail')).inside, 'Pinned menu offscreen');
  await page.getByRole('menuitem', { name: 'Log out', exact: true }).hover();
  await page.screenshot({ path: `${out}/03-profile-pinned.png`, fullPage: false });
  await page.keyboard.press('Escape');
  checks.push('Outside click dismisses; pinned rail menu stays visible and pointer-accessible');
  await page.setViewportSize({ width: 700, height: 900 });
  await page.getByRole('button', { name: 'Open navigation menu', exact: true }).click();
  assert(await page.getByRole('button', { name: 'Settings', exact: true }).count() === 0, 'Duplicate tablet Settings shortcut');
  await page.locator('button[aria-haspopup="menu"]:visible').click();
  assert((await measure('tablet drawer')).inside, 'Tablet menu outside viewport');
  await page.screenshot({ path: `${out}/05-profile-tablet.png`, fullPage: false });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Close navigation menu', exact: true }).click();
  checks.push('700px drawer menu stays in viewport across the sm absolute-position breakpoint');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation menu', exact: true }).click();
  // Mobile sidebar card is the visible menu trigger (the desktop trigger is hidden by md:block).
  const mobileAccount = page.locator('button[aria-haspopup="menu"]:visible');
  assert(await page.getByRole('button', { name: 'Settings', exact: true }).count() === 0, 'Duplicate mobile Settings shortcut');
  await mobileAccount.click();
  assert((await measure('mobile drawer')).inside, 'Mobile menu outside viewport');
  await page.screenshot({ path: `${out}/04-profile-mobile.png`, fullPage: false });
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Open navigation menu', exact: true }).click();
  await mobileAccount.click();
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/auth/sign-out')),
    page.getByRole('menuitem', { name: 'Log out', exact: true }).click(),
  ]);
  await page.waitForFunction(() => localStorage.getItem('antflow-auth-token-v1') === null);
  await page.waitForFunction(() => document.title === 'AntFlow — Autonomous Product Security Workforce');
  assert(await page.getByRole('menu').count() === 0, 'Menu remained after logout');
  assert(requests.filter(r => r.method === 'POST').length === 1, 'Unexpected POST count');
  assert(errors.length === 0, 'Browser errors: ' + JSON.stringify(errors));
  checks.push('Mobile profile fits viewport; Settings navigates and closes drawer; Log out clears token and exits workspace');
  return { checks, bounds, errors, requests, fixtureOnly: true };
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [mcpCli, '--headless', '--isolated', '--no-sandbox', '--ignore-roots',
    '--executable-path', chromium, '--viewport-size', '1440x900',
    '--image-responses', 'omit', '--output-dir', out],
  stderr: 'pipe',
});
const client = new Client({ name: 'antflow-issue36-review', version: '1.0.0' });
try {
  await client.connect(transport);
  const result = await client.callTool({ name: 'browser_run_code_unsafe', arguments: {
    code: `async (page) => (${review.toString()})(page, ${JSON.stringify(out)}, ${JSON.stringify(phase)})`,
  } });
  writeFileSync(`${out}/mcp-${phase}.json`, JSON.stringify({ tool: 'browser_run_code_unsafe', result }, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (result.isError) throw new Error('Playwright MCP review failed; inspect the transcript.');
} finally {
  await client.close();
}
