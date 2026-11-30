// Executed exclusively through the Playwright MCP tools supplied by capture.mjs.
export async function captureReviewWorkflows({ run, capture }) {
  await run('Repository detail and complete invariant lifecycle', `async (page) => {
    await page.getByRole('button', { name: 'Engineer review workspace', exact: true }).click();
    await page.getByRole('heading', { name: 'Example Service · Synthetic', exact: true }).waitFor();
  }`);
  await capture('Repository detail overview', '09-repository-overview.png');
  await run('Invariant failure, retry and frozen explanation', `async (page) => {
    await page.getByRole('tab', { name: 'Invariants', exact: true }).click();
    await page.getByRole('button', { name: 'Simulate operationalize', exact: true }).click();
    await page.getByRole('button', { name: 'Simulate operationalization failure', exact: true }).click();
    await page.getByText('Sample operationalization failed · retry available', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Retry sample operationalization', exact: true }).click();
    await page.getByRole('button', { name: 'Complete sample check', exact: true }).click();
    await page.getByRole('checkbox', { name: 'I reviewed the sample explanation for statement v1.' }).check();
    await page.getByLabel('Review reason', { exact: true }).fill('Reviewed the example explanation and normal-use control.');
  }`);
  await capture('Frozen invariant and version-bound review', '10-invariant-frozen-review.png', true, '[aria-label="Business invariants"]');
  await run('Invariant review, edit invalidation and confirmed deletion', `async (page) => {
    await page.getByRole('button', { name: 'Simulate invariant review', exact: true }).click();
    await page.getByText('Reviewed in preview only', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit statement', exact: true }).click();
    await page.getByLabel('Edit business rule', { exact: true }).fill('A record can be changed only by its owner.');
    await page.getByRole('button', { name: 'Save new sample version', exact: true }).click();
    await page.getByText('Declared · no check yet', { exact: true }).waitFor();
    if (await page.getByText('Reviewed in preview only', { exact: true }).count()) throw new Error('Review survived statement edit');
    await page.getByLabel('New business rule', { exact: true }).fill('Archived records cannot be modified.');
    await page.getByRole('button', { name: 'Declare sample invariant', exact: true }).click();
    const extra = page.locator('article.review-card').filter({ has: page.getByText('Archived records cannot be modified.', { exact: true }) });
    await extra.getByRole('button', { name: 'Delete sample', exact: true }).click();
    await extra.getByRole('button', { name: 'Cancel delete', exact: true }).click();
    await extra.getByRole('button', { name: 'Delete sample', exact: true }).click();
    await extra.getByRole('button', { name: 'Confirm delete sample', exact: true }).click();
    if (await page.getByText('Archived records cannot be modified.', { exact: true }).count()) throw new Error('Deletion failed');
    return { declared: true, failedThenRetried: true, frozenThenReviewed: true, editedReviewInvalidated: true, deleteConfirmed: true };
  }`);
  await capture('Edited statement invalidates the previous review', '11-invariant-version-invalidated.png', true, '[aria-label="Business invariants"]');
  await run('Missed bugs: validation, safe report and cancel', `async (page) => {
    await page.getByRole('tab', { name: 'Missed Bugs', exact: true }).click();
    await page.getByRole('button', { name: 'Report missed bug', exact: true }).click();
    await page.getByLabel('Bug title', { exact: true }).fill('Example replay problem');
    await page.getByLabel('Vulnerability class', { exact: true }).fill('CWE-841');
    await page.getByLabel('Route (optional)', { exact: true }).fill('POST /records');
    await page.getByLabel('How could it be exploited?', { exact: true }).fill('Bearer synthetic-test-value-not-a-real-credential');
    await page.getByRole('button', { name: 'Save sample report', exact: true }).click();
    await page.getByText('Remove credentials, tokens, or private keys before continuing.', { exact: true }).waitFor();
    await page.getByLabel('How could it be exploited?', { exact: true }).fill('The same completed operation may be replayed.');
    await page.getByRole('button', { name: 'Save sample report', exact: true }).click();
    await page.getByRole('heading', { name: 'Example replay problem', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Report missed bug', exact: true }).click();
    await page.getByLabel('Bug title', { exact: true }).fill('Unsaved draft');
    await page.getByRole('button', { name: 'Cancel report', exact: true }).click();
    if (await page.getByRole('heading', { name: 'Unsaved draft', exact: true }).count()) throw new Error('Cancelled report saved');
    return { credentialRejected: true, unverifiedReportSaved: true, cancellation: true };
  }`);
  await capture('Unverified missed-bug report', '12-missed-bug-report.png', true, '[aria-label="Missed bugs"]');
  await run('Open the unreviewed VEX preview', `async (page) => {
    await page.getByRole('region', { name: 'Synthetic review workspace', exact: true }).getByRole('button', { name: 'VEX', exact: true }).click();
    await page.getByRole('region', { name: 'Advisory verification & VEX', exact: true }).waitFor();
  }`);
  await capture('Unreviewed VEX and verification chain', '13-vex-unreviewed.png', true, '[aria-label="Advisory verification & VEX"]');
  await run('VEX chain, review and synthetic OpenVEX export', `async (page) => {
    await page.getByRole('region', { name: 'Synthetic review workspace', exact: true }).getByRole('button', { name: 'VEX', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Advisory verification & VEX', exact: true });
    await panel.getByRole('heading', { name: 'Advisory verification & VEX', exact: true }).waitFor();
    const download1 = page.waitForEvent('download');
    await panel.getByRole('button', { name: 'Export sample OpenVEX', exact: true }).click();
    if (!(await download1).suggestedFilename().includes('SYNTHETIC')) throw new Error('Export not clearly marked');
    let data = JSON.parse(await panel.locator('details.review-card pre').innerText());
    if (data.statements[0].status !== 'under_investigation' || !data['x-antflow-synthetic']) throw new Error('Unreviewed VEX became negative');
    await panel.getByRole('checkbox', { name: 'I reviewed this sample statement and its supplied evidence.' }).check();
    await panel.getByLabel('VEX review reason', { exact: true }).fill('Reviewed the sample lockfile evidence.');
    await panel.getByRole('button', { name: 'Simulate VEX review', exact: true }).click();
    const download2 = page.waitForEvent('download');
    await panel.getByRole('button', { name: 'Export sample OpenVEX', exact: true }).click();
    await download2;
    data = JSON.parse(await panel.locator('details.review-card pre').innerText());
    if (data.statements[0].status !== 'not_affected' || data.statements[0].justification !== 'component_not_present') throw new Error('Reviewed sample VEX export mismatch');
    await panel.getByLabel('VEX classification', { exact: true }).selectOption('under_investigation');
    if (await panel.locator('.review-select-row').count() !== 1) throw new Error('Classification filter failed');
    await panel.getByLabel('VEX classification', { exact: true }).selectOption('');
    return { sampleDownload: true, unreviewedNegativeHeld: true, reviewedStatusExported: true, classificationFilter: true };
  }`);
  await capture('Reviewed sample VEX and local OpenVEX export', '14-vex-reviewed-export.png', true, '[aria-label="Advisory verification & VEX"]');
  await run('Finding feedback, duplicate scope and unchanged evidence semantics', `async (page) => {
    await page.getByRole('region', { name: 'Synthetic review workspace', exact: true }).getByRole('button', { name: 'Finding feedback', exact: true }).click();
    await page.getByRole('heading', { name: 'Incident feedback · Synthetic', exact: true }).waitFor();
    await page.getByLabel('Feedback verdict', { exact: true }).selectOption('duplicate');
    await page.getByLabel('Feedback reason', { exact: true }).fill('Same sample object-access issue.');
    if (!await page.getByRole('button', { name: 'Save sample feedback', exact: true }).isDisabled()) throw new Error('Missing duplicate destination accepted');
    await page.getByLabel('Duplicate of sample incident', { exact: true }).selectOption('preview-related-incident');
    await page.getByRole('button', { name: 'Save sample feedback', exact: true }).click();
    await page.getByText('Duplicate of preview-related-incident', { exact: true }).waitFor();
    await page.getByLabel('Feedback verdict', { exact: true }).selectOption('false_positive');
    await page.getByLabel('Feedback reason', { exact: true }).fill('Sample engineer interpretation only.');
    await page.getByRole('button', { name: 'Save sample feedback', exact: true }).click();
    return { duplicateRequired: true, feedbackHistory: true, notAnArbiterOverride: true };
  }`);
  await capture('Finding feedback history and duplicate scope', '15-finding-feedback.png', true, '[aria-label="Sample finding feedback"]');
  await run('Open pending skill proposals', `async (page) => {
    await page.getByRole('region', { name: 'Synthetic review workspace', exact: true }).getByRole('button', { name: 'Skill approvals', exact: true }).click();
    await page.getByRole('region', { name: 'Skill upgrade reviews', exact: true }).waitFor();
  }`);
  await capture('Skill diffs and regression-gated decisions', '16-skill-proposals.png', true, '[aria-label="Skill upgrade reviews"]');
  await run('Skill regression and human review guards', `async (page) => {
    await page.getByRole('region', { name: 'Synthetic review workspace', exact: true }).getByRole('button', { name: 'Skill approvals', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Skill upgrade reviews', exact: true });
    let card = panel.locator('article.review-card').filter({ hasText: 'Object-access investigation' });
    if (!await card.getByRole('button', { name: 'Simulate skill approval', exact: true }).isDisabled()) throw new Error('Skill approved before regression');
    await card.getByRole('button', { name: 'Start sample regression', exact: true }).click();
    await card.getByRole('button', { name: 'Complete sample: failed', exact: true }).click();
    if (!await card.getByRole('button', { name: 'Simulate skill approval', exact: true }).isDisabled()) throw new Error('Failed regression approved');
    await card.getByRole('button', { name: 'Start sample regression', exact: true }).click();
    await card.getByRole('button', { name: 'Complete sample: passed', exact: true }).click();
    await card.getByRole('checkbox').check();
    await card.getByLabel('Skill decision reason', { exact: true }).fill('Reviewed this exact version and passed sample report.');
    await card.getByRole('button', { name: 'Simulate skill approval', exact: true }).click();
    await card.getByText('approved · preview only', { exact: true }).waitFor();
    const second = panel.locator('article.review-card').filter({ hasText: 'Patch regression strategy' });
    await second.getByRole('checkbox').check();
    await second.getByLabel('Skill decision reason', { exact: true }).fill('Sample regression failed.');
    await second.getByRole('button', { name: 'Simulate skill rejection', exact: true }).click();
    await second.getByText('rejected · preview only', { exact: true }).waitFor();
    await panel.getByLabel('Skill proposal status', { exact: true }).selectOption('approved');
    if (await panel.locator('article.review-card').count() !== 1) throw new Error('Skill filter failed');
    return { noReportDenied: true, failedDenied: true, matchingPassApproved: true, rejection: true, filtering: true };
  }`);
  await capture('Exact-version passed sample approval', '17-skill-reviewed.png', true, '[aria-label="Skill upgrade reviews"]');
  await run('Overview computed metrics and denominator', `async (page) => {
    const bar = page.getByRole('region', { name: 'Synthetic review workspace', exact: true });
    await bar.getByRole('button', { name: 'Overview', exact: true }).click();
    const summary = page.getByRole('region', { name: 'Synthetic campaign summary', exact: true });
    await summary.getByText('33.3%', { exact: false }).waitFor();
    if (!(await summary.innerText()).includes('1 / 3 closed sample campaigns')) throw new Error('Metric denominator wrong');
  }`);
  await capture('Computed sample Overview with explicit denominator', '18-overview-metrics.png', true, '[aria-label="Synthetic campaign summary"]');
  await run('Preview exit, discarded edits and clean re-entry', `async (page) => {
    const bar = page.getByRole('region', { name: 'Synthetic review workspace', exact: true });
    await bar.getByRole('button', { name: 'Exit review preview', exact: true }).click();
    await page.getByRole('region', { name: 'Campaign activity', exact: true }).waitFor();
    if (await page.getByRole('region', { name: 'Synthetic campaign summary', exact: true }).count()) throw new Error('Synthetic metrics persisted after exit');
    await page.getByRole('button', { name: 'Enable review preview', exact: true }).click();
    await page.getByRole('region', { name: 'Synthetic review workspace', exact: true }).getByRole('button', { name: 'Sample repository', exact: true }).click();
    await page.getByRole('tab', { name: 'Invariants', exact: true }).click();
    await page.getByText('A user can read only their own private records.', { exact: true }).waitFor();
    if (await page.getByText('A record can be changed only by its owner.', { exact: true }).count()) throw new Error('Prior sample edits survived exit');
    await page.getByRole('tab', { name: 'Missed Bugs', exact: true }).click();
    if (await page.getByRole('heading', { name: 'Example replay problem', exact: true }).count()) throw new Error('Prior report survived exit');
    return { metricsComputed: true, feedbackDidNotRewriteCampaigns: true, exitReset: true, freshReentry: true };
  }`);
  await run('Member read-only preview and zero new integration requests', `async (page) => {
    page.uiReviewRoles = ['member'];
    await page.reload();
    await page.getByRole('navigation', { name: 'Office campaign activity' }).getByRole('button', { name: 'Campaigns', exact: true }).click();
    await page.getByRole('button', { name: 'Synthetic preview', exact: true }).click();
    await page.getByRole('button', { name: 'Engineer review workspace', exact: true }).click();
    await page.getByText('Read-only preview: org_admin is required for simulated write actions.', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Invariants', exact: true }).click();
    if (!await page.getByRole('button', { name: 'Declare sample invariant', exact: true }).isDisabled()) throw new Error('Member invariant write enabled');
    if (!await page.getByRole('button', { name: 'Simulate operationalize', exact: true }).isDisabled()) throw new Error('Member operationalize enabled');
  }`);
  await capture('Member read-only invariant preview', '19-member-read-only.png');
  await run('Member skill decisions and network boundary assertions', `async (page) => {
    await page.getByRole('region', { name: 'Synthetic review workspace', exact: true }).getByRole('button', { name: 'Skill approvals', exact: true }).click();
    for (const button of await page.getByRole('button', { name: 'Simulate skill approval', exact: true }).all()) if (!await button.isDisabled()) throw new Error('Member skill review enabled');
    const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
    const latest = page.uiCapture;
    const newEndpoints = latest.requests.filter(path => path.split('/').some(part => ['invariants', 'missed-bugs', 'feedback', 'vex', 'skill-versions'].includes(part)));
    if (latest.mutations.length || newEndpoints.length) throw new Error('New FE crossed a network write/integration boundary');
    if (latest.errors.length) throw new Error('Browser errors: ' + latest.errors.join('; '));
    if (overflow) throw new Error('Horizontal overflow: ' + overflow);
    return { memberWritesDisabled: true, networkMutationRequests: latest.mutations.length, newIntegrationRequests: newEndpoints, browserErrors: latest.errors, softwareWebglWarnings: latest.warnings, horizontalOverflowPx: overflow };
  }`);

  await run('Registered target never substitutes synthetic invariants', `async (page) => {
    await page.getByRole('region', { name: 'Synthetic review workspace', exact: true }).getByRole('button', { name: 'Exit review preview', exact: true }).click();
    await page.getByRole('button', { name: 'Repositories', exact: true }).first().click({ position: { x: 18, y: 20 } });
    await page.getByPlaceholder('Filter repositories by name, targetId, stack, or source…', { exact: true }).focus();
    await page.mouse.move(1300, 100);
    await page.waitForFunction(() => document.querySelector('aside[aria-label="Primary navigation"]')?.getAttribute('data-expanded') === 'false');
    await page.getByRole('heading', { name: 'Service One', exact: true }).getByRole('button').click();
    await page.getByRole('tab', { name: 'Invariants', exact: true }).click();
    await page.getByText('Business invariants not connected', { exact: true }).waitFor();
    if (await page.getByRole('button', { name: 'Declare sample invariant', exact: true }).count()) throw new Error('Registered target silently substituted preview');
  }`);
  await capture('Explicit registered-target integration boundary', '20-integration-unavailable.png');
  await run('Inherited recorded workspace is retained separately', `async (page) => {
    await page.getByRole('button', { name: 'Campaigns', exact: true }).first().click({ position: { x: 18, y: 20 } });
    await page.getByRole('button', { name: 'Synthetic preview', exact: true }).click();
    await page.getByRole('button', { name: 'Recorded workspace demo', exact: true }).click();
    await page.getByLabel('Demo campaign', { exact: true }).waitFor();
  }`);
  await capture('Retained opt-in recorded workspace demo', '21-recorded-workspace.png');
}
