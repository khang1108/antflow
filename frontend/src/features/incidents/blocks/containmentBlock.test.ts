import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { containmentActionSchema } from '@contracts/index';
import { ContainmentBlock } from './ContainmentBlock';

vi.mock('@/store/useWorkforceStore', () => ({ useWorkforceStore: (select: (state: { authSession: null }) => unknown) => select({ authSession: null }) }));
afterEach(() => vi.useRealTimers());

const action = (status: 'active' | 'pending_approval' | 'expired' | 'lifted') => containmentActionSchema.parse({
  id: 'action', orgId: 'org', incidentId: 'incident', targetId: 'target', kind: 'block_signature', status,
  rule: { id: 'rule', kind: 'block_signature', path: '/profile', method: 'PATCH', description: 'Block exploit', matchers: [{ location: 'body', pattern: '__proto__' }] },
  policyId: null, approvalRequestId: null, activatedAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-08T00:00:00.000Z',
  liftedAt: null, liftedBy: null, liftReason: null, createdAt: '2026-01-01T00:00:00.000Z',
});
const render = (status: 'active' | 'pending_approval' | 'expired', merged = false) => renderToStaticMarkup(createElement(ContainmentBlock, {
  actions: [action(status)], detectionRules: [], onChanged: () => undefined, merged,
}));

it('pending approval never claims the rule protects traffic', () => {
  expect(render('pending_approval')).toContain('Not protected');
});
it('an expired timestamp is displayed as unprotected before the expiry job catches up', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-08T00:00:00.000Z'));
  const html = render('active');
  expect(html).toContain('Expired — no protection');
  expect(html).toContain('This rule no longer protects traffic');
  expect(html).not.toContain('Renew Shield');
});
it('merge is not presented as deployment confirmation', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-07T23:00:00.000Z'));
  const html = render('active', true);
  expect(html).toContain('Merged — does not prove deployment');
  expect(html).toContain('Not confirmed');
  expect(html).toContain('Expiring soon');
  expect(html).toContain('bg-amber-400');
  expect(html).toContain('border-l-amber-400');
  expect(html).not.toContain('bg-emerald-400');
});
it('uses the shared status and alert format for expired protection', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-08T00:00:00.000Z'));
  const html = render('active');
  expect(html).toContain('bg-rose-400');
  expect(html).toContain('border-l-rose-400');
});
it('formats deployment evidence and history as labeled, wrapping metadata', () => {
  const confirmed = {
    ...action('lifted'),
    deployment: { environment: 'Production', revision: 'release-42', evidence: 'Synthetic CI run', note: 'Manual review',
      confirmedBy: 'reviewer-with-a-long-identifier', confirmedAt: '2026-01-07T23:00:00.000Z' },
    history: [{ kind: 'deployment_confirmed' as const, at: '2026-01-07T23:00:00.000Z', actorId: 'reviewer-with-a-long-identifier', note: 'Manual attestation' }],
  };
  const html = renderToStaticMarkup(createElement(ContainmentBlock, { actions: [confirmed], detectionRules: [], onChanged: () => undefined, merged: true }));
  expect(html).toContain('<dt class="text-zinc-400">Environment</dt>');
  expect(html).toContain('Human attestation only');
  expect(html).toMatch(/datetime="2026-01-07T23:00:00.000Z"/i);
  expect(html).toContain('break-all font-mono');
});
