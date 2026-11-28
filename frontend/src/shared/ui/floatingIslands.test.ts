import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InlineAlert } from './InlineAlert';
import { InsightCard, IslandCard, SubCard } from './IslandCard';
import { SegmentedMeter } from './SegmentedMeter';
import { StatusPill } from './StatusPill';

describe('Floating Capsule Islands primitives', () => {
  it('renders SegmentedMeter with clamped aria values, 24 default ticks, and semantic tones', () => {
    const html = renderToStaticMarkup(
      createElement(SegmentedMeter, {
        value: 50,
        tone: 'emerald',
        label: 'Coverage',
        valueLabel: '50%',
      }),
    );

    expect(html).toContain('role="meter"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('Coverage');
    expect(html).toContain('50%');

    const activeTicks = html.match(/bg-emerald-400/g) ?? [];
    const inactiveTicks = html.match(/bg-\[#26262f\]/g) ?? [];
    expect(activeTicks).toHaveLength(12);
    expect(inactiveTicks).toHaveLength(12);

    const clampedHigh = renderToStaticMarkup(
      createElement(SegmentedMeter, { value: 180, segments: 64, tone: 'rose' }),
    );
    expect(clampedHigh).toContain('aria-valuenow="100"');
    expect(clampedHigh.match(/bg-rose-400/g) ?? []).toHaveLength(48);

    const clampedLow = renderToStaticMarkup(
      createElement(SegmentedMeter, { value: -15, segments: 0, tone: 'amber' }),
    );
    expect(clampedLow).toContain('aria-valuenow="0"');
    expect(clampedLow.match(/bg-\[#26262f\]/g) ?? []).toHaveLength(1);
  });

  it('renders IslandCard, SubCard, and InsightCard surface classes', () => {
    const islandHtml = renderToStaticMarkup(
      createElement(IslandCard, {
        hoverable: true,
        children: [
          createElement(SubCard, { key: 'sub', children: 'Nested card' }),
          createElement(InsightCard, {
            key: 'insight',
            tone: 'amber',
            title: 'Attention',
            children: 'Action required',
          }),
        ],
      }),
    );

    expect(islandHtml).toContain('af-island');
    expect(islandHtml).toContain('af-island-hover');
    expect(islandHtml).toContain('af-subcard');
    expect(islandHtml).toContain('af-insight-card');
    expect(islandHtml).toContain('af-insight-amber');
    expect(islandHtml).toContain('Attention');
  });

  it('keeps StatusPill capsule styling and expiring_soon amber-only invariant', () => {
    const expiringHtml = renderToStaticMarkup(
      createElement(StatusPill, { status: 'expiring_soon' }),
    );
    expect(expiringHtml).toContain('rounded-full');
    expect(expiringHtml).toContain('bg-amber-400');
    expect(expiringHtml).not.toContain('bg-emerald-400');

    const verifiedHtml = renderToStaticMarkup(
      createElement(StatusPill, { status: 'verified' }),
    );
    expect(verifiedHtml).toContain('rounded-full');
    expect(verifiedHtml).toContain('bg-emerald-400');

    const immuneHtml = renderToStaticMarkup(
      createElement(StatusPill, { status: 'immune' }),
    );
    expect(immuneHtml).toContain('rounded-full');
    expect(immuneHtml).toContain('bg-emerald-400');

    const criticalHtml = renderToStaticMarkup(
      createElement(StatusPill, { status: 'CRITICAL' }),
    );
    expect(criticalHtml).toContain('rounded-full');
    expect(criticalHtml).toContain('bg-rose-400');

    const alreadyOpenHtml = renderToStaticMarkup(
      createElement(StatusPill, { status: 'already_open' }),
    );
    expect(alreadyOpenHtml).toContain('rounded-full');
    expect(alreadyOpenHtml).toContain('bg-sky-400');
  });

  it('preserves InlineAlert semantic left accent and rounded-2xl surface', () => {
    const warnHtml = renderToStaticMarkup(
      createElement(InlineAlert, { tone: 'warning', title: 'Warning', children: 'Check TTL' }),
    );
    expect(warnHtml).toContain('rounded-2xl');
    expect(warnHtml).toContain('border-l-amber-400');

    const dangerHtml = renderToStaticMarkup(
      createElement(InlineAlert, { tone: 'danger', title: 'Blocked', children: 'Revoked' }),
    );
    expect(dangerHtml).toContain('rounded-2xl');
    expect(dangerHtml).toContain('border-l-rose-400');
  });
});
