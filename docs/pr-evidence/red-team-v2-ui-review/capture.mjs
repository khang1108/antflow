// Playwright MCP transport only; no direct Playwright browser launch.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { captureReviewWorkflows } from './review-workflows.mjs';

const sdkRoot = process.env.MCP_SDK_ESM ?? '/home/huylhn/.local/share/plantuml-mcp/node_modules/@modelcontextprotocol/sdk/dist/esm';
const { Client } = await import(pathToFileURL(path.join(sdkRoot, 'client/index.js')).href);
const { StdioClientTransport } = await import(pathToFileURL(path.join(sdkRoot, 'client/stdio.js')).href);

const evidence = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(path.join(evidence, 'full-pages'), { recursive: true });
const root = path.resolve(evidence, '../../..');
const git = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'submodule.recurse=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
const sourceCommit = git('rev-parse', 'HEAD');
if (git('diff', '--name-only', 'HEAD', '--', 'frontend/src')) throw new Error('Frontend source differs from the published source commit');
const screenshots = [];
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [
    process.env.PLAYWRIGHT_MCP_CLI ?? '/home/huylhn/.npm/_npx/9833c18b2d85bc59/node_modules/@playwright/mcp/cli.js',
    '--headless', '--isolated', '--no-sandbox', '--ignore-roots', '--caps', 'devtools',
    '--executable-path', process.env.CHROMIUM_PATH ?? '/home/huylhn/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
    '--viewport-size', '1440x900', '--image-responses', 'omit', '--output-dir', evidence,
  ],
  stderr: 'pipe',
});
const client = new Client({ name: 'antflow-campaign-ui-capture', version: '1.0.0' });
const transcript = [];
async function call(label, name, args) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content?.filter((item) => item.type === 'text').map((item) => item.text).join('\n') ?? '';
  transcript.push({ label, tool: name, isError: Boolean(result.isError), text });
  writeFileSync(path.join(evidence, 'mcp-transcript.json'), JSON.stringify(transcript, null, 2) + '\n');
  console.log(label, text.slice(0, 3000));
  if (result.isError) throw new Error(`MCP tool failed: ${label}`);
  return text;
}
const run = (label, code) => {
  new Function('return (' + code + '\n)');
  return call(label, 'browser_run_code_unsafe', { code });
};
const resultJson = (text) => JSON.parse(text.split('### Result\n')[1].split('\n### ')[0]);
async function capture(label, filename, fullPage = true, selector = null) {
  const metadata = resultJson(await run('Prepare ' + filename, 'async (page) => {' +
    'await page.evaluate(async () => {' +
      'if (document.activeElement instanceof HTMLElement) document.activeElement.blur();' +
      'window.scrollTo({ top: 0, left: 0, behavior: "instant" }); await document.fonts.ready;' +
      'await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));' +
    '});' +
    'return { scrollY: await page.evaluate(() => scrollY), viewport: page.viewportSize(),' +
      'horizontalOverflowPx: await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)),' +
      'box: ' + (selector ? 'await page.locator(' + JSON.stringify(selector) + ').boundingBox()' : 'null') + ' };' +
  '}'));
  if (metadata.scrollY || metadata.horizontalOverflowPx) throw new Error('Invalid capture geometry: ' + filename);
  const original = selector ? path.join('full-pages', filename) : filename;
  await call(label, 'browser_take_screenshot', { filename: path.join(evidence, original), type: 'png', fullPage, scale: 'css' });
  if (selector) {
    const box = metadata.box;
    if (!box || box.width <= 0 || box.height <= 0) throw new Error('Missing crop region: ' + selector);
    // Crop only: original native MCP full-page PNG is retained; no DOM/styles/content are changed.
    execFileSync('python3', ['-c', [
      'import sys, json, math',
      'from PIL import Image',
      'im = Image.open(sys.argv[1])',
      'b = json.loads(sys.argv[3])',
      'rect = (max(0, math.floor(b["x"])-8), max(0, math.floor(b["y"])-8), min(im.width, math.ceil(b["x"]+b["width"])+8), min(im.height, math.ceil(b["y"]+b["height"])+8))',
      'im.crop(rect).save(sys.argv[2])',
    ].join('\n'), path.join(evidence, original), path.join(evidence, filename), JSON.stringify(box)]);
  }
  screenshots.push({ label, filename, original, fullPage, selector, geometry: metadata,
    sha256: createHash('sha256').update(readFileSync(path.join(evidence, filename))).digest('hex') });
}
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  writeFileSync(path.join(evidence, 'mcp-tools.json'), JSON.stringify(tools.map(({ name, inputSchema }) => ({ name, inputSchema })), null, 2) + '\n');
  for (const name of ['browser_run_code_unsafe', 'browser_take_screenshot']) {
    if (!tools.some((tool) => tool.name === name)) throw new Error(`Required MCP tool absent: ${name}`);
  }
  await run('Open real UI with synthetic browser-intercepted APIs', readFileSync(path.join(evidence, 'setup.js'), 'utf8'));
  await capture('Campaign list', '01-campaigns-list.png', false);
  await run('Open campaign summary', `async (page) => {
    await page.getByRole('textbox', { name: 'Search', exact: true }).fill('campaign-confirmed');
    await page.getByRole('button', { name: 'Service One', exact: true }).click();
    await page.getByRole('heading', { name: 'Investigation at a glance' }).waitFor();
  }`);
  await capture('Summary tab', '02-campaign-summary.png');
  await run('Show agents and owner workers', `async (page) => {
    await page.getByRole('tab', { name: 'Agents', exact: true }).click();
    await page.getByRole('heading', { name: 'Recorded agents', exact: true }).waitFor();
  }`);
  await capture('Agents tab', '03-campaign-agents.png');
  await run('Expand coverage evidence', `async (page) => {
    await page.getByRole('tab', { name: 'Coverage', exact: true }).click();
    await page.locator('.rt-playbook summary').click();
    await page.getByText('Authenticated cross-user request rejected by the application.', { exact: true }).first().waitFor();
  }`);
  await capture('Coverage tab', '04-campaign-coverage.png');
  await run('Show candidate evidence', `async (page) => {
    await page.getByRole('tab', { name: 'Findings & Evidence', exact: true }).click();
    await page.getByRole('heading', { name: 'Cross-user record access', exact: true }).waitFor();
  }`);
  await capture('Findings and Evidence tab', '05-campaign-evidence.png');
  await run('Open isolated built-in preview, inconclusive example', `async (page) => {
    await page.getByRole('button', { name: 'Campaigns', exact: true }).last().click();
    await page.getByRole('button', { name: 'Synthetic preview', exact: true }).click();
    await page.getByLabel('Synthetic campaign outcome').selectOption('sample-inconclusive');
    await page.getByRole('tab', { name: 'Coverage', exact: true }).click();
    await page.locator('.rt-playbook summary').click();
    await page.getByText('Synthetic example: no suitable sandbox identity was acquired.', { exact: true }).waitFor();
  }`);
  await capture('Inconclusive with blocked coverage', '06-inconclusive-blocked.png');
  await run('Show clean-within-scope example', `async (page) => {
    await page.getByLabel('Synthetic campaign outcome').selectOption('sample-clean');
    await page.getByRole('heading', { name: 'Investigation at a glance' }).waitFor();
  }`);
  await capture('Clean within tested scope', '07-clean-within-scope.png');
  await run('Show built-in preview evidence', `async (page) => {
    await page.getByLabel('Synthetic campaign outcome').selectOption('sample-confirmed');
    await page.getByRole('tab', { name: 'Findings & Evidence', exact: true }).click();
  }`);
  await capture('Synthetic preview evidence', '08-synthetic-preview.png');
  await captureReviewWorkflows({ run, capture });
  const diagnostics = resultJson(await run('Capture diagnostics', `async (page) => {
    const result = { fixture: 'Synthetic-only, no real backend/model/attack/approval', viewport: page.viewportSize(), horizontalOverflowPx: await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), ...page.uiCapture };
    if (result.mutations.length) throw new Error('Unexpected API mutation');
    if (result.errors.length) throw new Error('Unexpected browser error: ' + result.errors.join('; '));
    if (result.horizontalOverflowPx) throw new Error('Unexpected horizontal overflow');
    const newIntegrationRequests = result.requests.filter(path => path.split('/').some(part => ['invariants', 'missed-bugs', 'feedback', 'vex', 'skill-versions'].includes(part)));
    if (newIntegrationRequests.length) throw new Error('New preview crossed an integration boundary');
    return { ...result, newIntegrationRequests };
  }`));
  if (screenshots.length !== 21) throw new Error('Incomplete screenshot set');
  writeFileSync(path.join(evidence, 'capture-status.json'), JSON.stringify({ status: 'passed', sourceCommit, capturedAt: new Date().toISOString(), browser: 'Chromium', transport: 'Playwright MCP over SDK stdio', frontend: 'Vite production preview :4491', viewport: '1440x900', screenshotCount: screenshots.length, synthetic: true, diagnostics, screenshots }, null, 2) + '\n');
} catch (error) {
  writeFileSync(path.join(evidence, 'capture-status.json'), JSON.stringify({ status: 'failed', sourceCommit, error: String(error), synthetic: true }, null, 2) + '\n');
  throw error;
} finally {
  await client.close();
}
