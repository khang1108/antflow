import { describe, expect, it } from 'vitest';
import { unconfirmedIncidentStatus } from './03-campaign.step';

describe('unconfirmed incident reporting', () => {
  it('requires a tested scope with negative evidence for each applicable result', () => {
    expect(unconfirmedIncidentStatus('closed_clean', ['not_applicable', 'probed_negative'])).toBe('not_exploitable');
    expect(unconfirmedIncidentStatus('closed_clean', [])).toBe('inconclusive');
    expect(unconfirmedIncidentStatus('closed_clean', ['not_applicable'])).toBe('inconclusive');
    expect(unconfirmedIncidentStatus('closed_clean', ['probed_negative', 'candidate_submitted'])).toBe('inconclusive');
    expect(unconfirmedIncidentStatus('closed_inconclusive', ['probed_negative'])).toBe('inconclusive');
  });

  it('preserves operational outcomes', () => {
    expect(unconfirmedIncidentStatus('failed', [])).toBe('failed');
    expect(unconfirmedIncidentStatus('cancelled', [])).toBe('cancelled');
  });
});
