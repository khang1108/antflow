import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const sdkRoot = process.env.MCP_SDK_ESM_ROOT;
const mcpCli = process.env.PLAYWRIGHT_MCP_CLI;
const chromium = process.env.PLAYWRIGHT_CHROMIUM;
const previewUrl = process.env.REVIEW_URL ?? 'http://127.0.0.1:4487/';
if (!sdkRoot || !mcpCli || !chromium) {
  throw new Error('Set MCP_SDK_ESM_ROOT, PLAYWRIGHT_MCP_CLI and PLAYWRIGHT_CHROMIUM to installed local tools.');
}
const { Client } = await import(pathToFileURL(`${sdkRoot}/client/index.js`).href);
const { StdioClientTransport } = await import(pathToFileURL(`${sdkRoot}/client/stdio.js`).href);
const out = `${process.cwd()}/docs/pr-evidence/settings-issue37`;
mkdirSync(out, { recursive: true });

// Executed by Playwright MCP only. Isolated browser, synthetic identity, no real API traffic.
async function review(page, out, previewUrl) {
  const errors = [], warnings = [], requests = [], checks = [], layouts = [];
  let models = 'enabled';
  const session = {
    sessionId: 'synthetic-issue37',
    organization: { id: 'review-org', name: 'UI Review (Synthetic)', slug: 'ui-review', createdAt: '2026-11-30T00:00:00.000Z' },
    principal: { id: 'review-user', orgId: 'review-org', displayName: 'Demo Reviewer', email: 'reviewer@example.invalid', initials: 'DR', roles: ['org_admin'], authSource: 'local_session' },
  };
  function assert(value, message) { if (!value) throw new Error(message); }
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
    if (m.type() === 'warning') warnings.push(m.text());
  });
  await page.addInitScript(() => localStorage.setItem('antflow-auth-token-v1', 'synthetic-ui-only'));
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    requests.push({ method: req.method(), path });
    if (req.method() !== 'GET') {
      errors.push('Unexpected mutation: ' + path);
      return route.abort();
    }
    let body;
    if (path.endsWith('/auth/status')) body = { hasAccounts: true };
    else if (path.endsWith('/auth/me')) body = { session };
    else if (path.endsWith('/workers/principals')) body = { principals: [session.principal] };
    else if (path.endsWith('/workers')) body = { workers: [] };
    else if (path.endsWith('/notifications')) body = { notifications: [] };
    else if (path.endsWith('/approvals')) body = { approvals: [] };
    else if (path.endsWith('/containment/pending')) body = { actions: [] };
    else if (path.endsWith('/incidents')) body = { incidents: [] };
    else if (path.endsWith('/audits')) body = { auditRuns: [] };
    else if (path.endsWith('/runtime-status')) body = { watchdog: { enabled: false, inFlight: false }, anomaly: { enabled: false }, auditScheduler: { enabled: false }, gateway: { listening: false, port: 4330, servingTargetsCount: 0 }, sandbox: { enabled: true }, notifications: { inApp: true, slackConfigured: false }, demoEnabled: false };
    else if (path.endsWith('/llm/available-models')) body = { providers: models === 'enabled' ? [{ id: 'synthetic-provider', displayName: 'Review Models (Synthetic)', provider: 'bedrock', defaultModel: 'review-model-fast', isDefault: true, models: ['review-model-fast', 'review-model-strong'] }] : [] };
    else { errors.push('Unexpected API: ' + path); body = {}; }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });

  async function openSettings() {
    await page.goto(previewUrl);
    await page.getByRole('button', { name: 'Account menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
    await page.getByText('Loading available models…', { exact: true }).waitFor({ state: 'hidden' });
    const pin = page.locator('header').getByRole('button', { name: 'Pin navigation dock open', exact: true });
    if (await pin.count()) await pin.click();
    await page.mouse.move(1200, 100);
    await page.locator('aside').evaluate(el => Promise.all(el.parentElement.getAnimations({ subtree: true }).filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)));
  }
  async function inspect(label, screenshot) {
    const text = await page.locator('body').innerText();
    assert(!/Secret-Blind|Provider API keys and GitHub tokens|backend control plane/i.test(text), 'Removed security explainer still visible');
    assert(await page.getByRole('heading', { name: 'Available AI Models', exact: true }).isVisible(), 'Missing AI models section');
    assert(await page.getByRole('button', { name: 'Clear local data', exact: true }).isVisible(), 'Missing local-data control');
    const layout = await page.evaluate(() => ({ viewport: { width: innerWidth, height: innerHeight }, overflowPx: Math.max(0, document.documentElement.scrollWidth - innerWidth) }));
    assert(layout.overflowPx === 0, 'Desktop document overflow');
    layouts.push({ label, ...layout });
    await page.screenshot({ path: `${out}/${screenshot}`, fullPage: false });
  }

  await openSettings();
  await page.getByText('review-model-fast', { exact: true }).waitFor();
  await page.getByText('review-model-strong', { exact: true }).waitFor();
  // Non-admin label also contains the explanatory permission text.
  const org = page.getByRole('textbox', { name: /^Organization Name/ });
  const display = page.getByRole('textbox', { name: 'Display Name', exact: true });
  const save = page.getByRole('button', { name: 'Save profile', exact: true });
  assert(await org.isEnabled(), 'Admin organization input disabled');
  assert(await save.isDisabled(), 'Unchanged profile save enabled');
  await inspect('1440px admin with models', '01-settings-models-desktop.png');
  await display.fill('Draft Reviewer');
  assert(await save.isEnabled(), 'Display-name draft did not enable saving');
  await display.fill(session.principal.displayName);
  assert(await save.isDisabled(), 'Reverted draft did not disable saving');
  await org.fill('Draft Organization');
  assert(await save.isEnabled(), 'Organization draft did not enable saving');
  await org.fill(session.organization.name);
  assert(await save.isDisabled(), 'Reverted organization draft did not disable saving');
  checks.push('Desktop profile-menu Settings navigation; explainer absent; enabled provider/model labels retained; admin inputs and draft/reset save-state work');

  models = 'empty';
  await openSettings();
  await page.getByText('No AI models are enabled for your organization yet.', { exact: false }).waitFor();
  await inspect('1440px admin without models', '02-settings-empty-desktop.png');
  checks.push('Empty AI model state remains visible without the explainer');

  session.principal.roles = [];
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openSettings();
  assert(await org.isDisabled(), 'Non-admin organization field enabled');
  assert(await display.isEnabled(), 'Non-admin display name disabled');
  await page.getByText('Only org_admin can rename the organization.', { exact: true }).waitFor();
  await display.fill('Member Draft');
  assert(await save.isEnabled(), 'Non-admin display-name draft cannot be saved');
  await display.fill(session.principal.displayName);
  assert(await save.isDisabled(), 'Member reverted draft did not disable save');
  await inspect('1920px non-admin without models', '03-settings-member-desktop.png');
  checks.push('Non-admin org field disabled and display-name editing retained at 1920px; no mobile/tablet checks');

  assert(requests.every(r => r.method === 'GET'), 'API mutation occurred');
  assert(errors.length === 0, 'Browser errors: ' + JSON.stringify(errors));
  return { fixtureOnly: true, checks, layouts, errors, warnings, requests, mutations: 0 };
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [mcpCli, '--headless', '--isolated', '--no-sandbox', '--ignore-roots',
    '--executable-path', chromium, '--viewport-size', '1440x900',
    '--image-responses', 'omit', '--output-dir', out],
  stderr: 'pipe',
});
const client = new Client({ name: 'antflow-issue37-review', version: '1.0.0' });
try {
  await client.connect(transport);
  const result = await client.callTool({ name: 'browser_run_code_unsafe', arguments: {
    code: `async (page) => (${review.toString()})(page, ${JSON.stringify(out)}, ${JSON.stringify(previewUrl)})`,
  } });
  writeFileSync(`${out}/mcp-after.json`, JSON.stringify({ tool: 'browser_run_code_unsafe', result }, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (result.isError) throw new Error('Playwright MCP review failed; inspect the transcript.');
} finally {
  await client.close();
}
