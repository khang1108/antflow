import { describe, expect, it } from 'vitest';
import { formatLocalValue, pad2, parseLocalValue } from './dateTimeValues';

describe('dateTimeValues', () => {
  it('formats local calendar fields without converting to UTC', () => {
    expect(formatLocalValue(new Date(2026, 1, 3, 4, 5))).toBe('2026-02-03T04:05');
  });

  it('parses the displayed local date and time', () => {
    const parsed = parseLocalValue(' 2026-02-03T04:05 ');
    expect(parsed).toEqual(new Date(2026, 1, 3, 4, 5));
  });

  it.each([undefined, '', 'invalid', '2026-02-03', '2026-02-03 04:05'])(
    'retains the empty/invalid-input result for %s',
    (value) => expect(parseLocalValue(value)).toBeNull(),
  );

  it('preserves the existing prefix parser rather than adding stricter validation', () => {
    expect(parseLocalValue('2026-02-03T04:05:59')).toEqual(new Date(2026, 1, 3, 4, 5));
  });

  it('pads single digits without truncating larger values', () => {
    expect(pad2(3)).toBe('03');
    expect(pad2(123)).toBe('123');
  });
});
