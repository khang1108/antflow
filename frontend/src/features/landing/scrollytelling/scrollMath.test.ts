import { afterEach, describe, expect, it } from 'vitest';
import {
  LANDING_COPY,
  LANDING_LOCALE_STORAGE_KEY,
  persistLandingLocale,
  readInitialLandingLocale,
} from './landingI18n';
import {
  clamp01,
  computeActiveActFromPositions,
  computeActiveBeatFromCenters,
  computeActiveStepFromProgress,
  computePageScrollProgress,
  computeSectionProgress,
  resolveStepWithManualOverride,
  type LandingActId,
} from './scrollMath';

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');

afterEach(() => {
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'window');
  }
});

describe('scrollMath', () => {
  it('clamp01 clamps numeric bounds and handles non-finite inputs safely', () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(0)).toBe(0);
    expect(clamp01(0.42)).toBe(0.42);
    expect(clamp01(1)).toBe(1);
    expect(clamp01(1.8)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(clamp01(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('computePageScrollProgress normalizes document scroll and guards zero scrollable height', () => {
    expect(computePageScrollProgress(0, 2000, 1000)).toBe(0);
    expect(computePageScrollProgress(500, 2000, 1000)).toBe(0.5);
    expect(computePageScrollProgress(1000, 2000, 1000)).toBe(1);
    expect(computePageScrollProgress(1400, 2000, 1000)).toBe(1);
    expect(computePageScrollProgress(200, 800, 1000)).toBe(0);
    expect(computePageScrollProgress(Number.NaN, 2000, 1000)).toBe(0);
  });

  it('computeSectionProgress handles both tall sticky sections and short sections', () => {
    // Tall section (height 2400, viewport 800 -> travel 1600)
    expect(computeSectionProgress(100, 2400, 800)).toBe(0);
    expect(computeSectionProgress(0, 2400, 800)).toBe(0);
    expect(computeSectionProgress(-800, 2400, 800)).toBe(0.5);
    expect(computeSectionProgress(-1600, 2400, 800)).toBe(1);
    expect(computeSectionProgress(-2000, 2400, 800)).toBe(1);

    // Short section (height 400, viewport 800 -> travel 1200)
    expect(computeSectionProgress(800, 400, 800)).toBe(0);
    expect(computeSectionProgress(200, 400, 800)).toBe(0.5);
    expect(computeSectionProgress(-400, 400, 800)).toBe(1);

    // Degenerate dimensions
    expect(computeSectionProgress(0, 0, 800)).toBe(0);
    expect(computeSectionProgress(0, 400, 0)).toBe(0);
  });

  it('computeActiveStepFromProgress maps [0, 1] into discrete step indices', () => {
    expect(computeActiveStepFromProgress(0, 3)).toBe(0);
    expect(computeActiveStepFromProgress(0.32, 3)).toBe(0);
    expect(computeActiveStepFromProgress(0.34, 3)).toBe(1);
    expect(computeActiveStepFromProgress(0.66, 3)).toBe(1);
    expect(computeActiveStepFromProgress(0.67, 3)).toBe(2);
    expect(computeActiveStepFromProgress(1, 3)).toBe(2);
    expect(computeActiveStepFromProgress(0.9, 1)).toBe(0);
    expect(computeActiveStepFromProgress(0.9, 0)).toBe(0);
  });

  it('computeActiveBeatFromCenters selects closest beat center and breaks ties to earlier beat', () => {
    expect(computeActiveBeatFromCenters([100, 420, 760], 400)).toBe(1);
    expect(computeActiveBeatFromCenters([100, 420, 760], 260)).toBe(0);
    expect(computeActiveBeatFromCenters([Number.NaN, 500, 900], 450)).toBe(1);
    expect(computeActiveBeatFromCenters([], 450)).toBe(0);
  });

  it('resolveStepWithManualOverride holds manualStep until scrollStep moves to another beat', () => {
    expect(resolveStepWithManualOverride(0, 0, null)).toEqual({
      activeStep: 0,
      manualStep: null,
    });
    expect(resolveStepWithManualOverride(0, 0, 2)).toEqual({
      activeStep: 2,
      manualStep: 2,
    });
    expect(resolveStepWithManualOverride(1, 0, 2)).toEqual({
      activeStep: 1,
      manualStep: null,
    });
  });

  it('computeActiveActFromPositions tracks act crossing anchorY', () => {
    const acts: { id: LandingActId; top: number }[] = [
      { id: 'top', top: 0 },
      { id: 'act-signals', top: 700 },
      { id: 'office-stage', top: 1800 },
      { id: 'act-shield-trust', top: 3200 },
      { id: 'act-workforce', top: 4400 },
    ];
    expect(computeActiveActFromPositions(acts, 300)).toBe('top');
    expect(
      computeActiveActFromPositions(
        acts.map((item) => ({ ...item, top: item.top - 500 })),
        300,
      ),
    ).toBe('act-signals');
    expect(
      computeActiveActFromPositions(
        acts.map((item) => ({ ...item, top: item.top - 4300 })),
        300,
      ),
    ).toBe('act-workforce');
    expect(computeActiveActFromPositions([], 300)).toBe('top');
  });
});

describe('landingI18n', () => {
  it('readInitialLandingLocale and persistLandingLocale are safe under Node 26 stubbed localStorage', () => {
    expect(readInitialLandingLocale()).toBe('en');

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        localStorage: {},
      },
    });
    expect(readInitialLandingLocale()).toBe('en');
    expect(() => persistLandingLocale('vi')).not.toThrow();

    const backing = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        localStorage: {
          getItem: (key: string) => backing.get(key) ?? null,
          setItem: (key: string, value: string) => {
            backing.set(key, value);
          },
        },
      },
    });

    persistLandingLocale('vi');
    expect(backing.get(LANDING_LOCALE_STORAGE_KEY)).toBe('vi');
    expect(readInitialLandingLocale()).toBe('vi');

    backing.set(LANDING_LOCALE_STORAGE_KEY, 'fr');
    expect(readInitialLandingLocale()).toBe('en');
  });

  it('provides complete EN and VI Keynote copy with zero em-dashes and zero CSS gradient() strings', () => {
    const forbiddenGradPattern = new RegExp(['grad', 'ient\\('].join(''));
    const expectedActOrder: LandingActId[] = [
      'top',
      'act-signals',
      'office-stage',
      'act-shield-trust',
      'act-workforce',
    ];

    for (const locale of ['en', 'vi'] as const) {
      const copy = LANDING_COPY[locale];
      const serialized = JSON.stringify(copy);

      expect(serialized).not.toContain('—');
      expect(serialized).not.toMatch(forbiddenGradPattern);

      expect(copy.nav.acts).toHaveLength(5);
      expect(copy.nav.acts.map((act) => act.id)).toEqual(expectedActOrder);
      for (const act of copy.nav.acts) {
        expect(act.href).toBe(`#${act.id}`);
        expect(act.label.length).toBeGreaterThan(0);
        expect(act.shortLabel.length).toBeGreaterThan(0);
      }

      expect(copy.nav.signIn.length).toBeGreaterThan(0);
      expect(copy.nav.enterStudio.length).toBeGreaterThan(0);
      expect(copy.nav.openStudio.length).toBeGreaterThan(0);
      expect(copy.nav.localeLabel.length).toBeGreaterThan(0);

      expect(copy.act1Signals.showHeaderInStage).toBe(false);
      expect(copy.act3Shield.showHeaderInStage).toBe(true);

      for (const chapter of [copy.act1Signals, copy.act3Shield]) {
        expect(chapter.eyebrow.length).toBeGreaterThan(0);
        expect(chapter.heading.length).toBeGreaterThan(0);
        expect(chapter.lead.length).toBeGreaterThan(0);
        expect(typeof chapter.showHeaderInStage).toBe('boolean');
        expect(chapter.stepLabels).toHaveLength(3);
        for (const label of chapter.stepLabels) {
          expect(label.length).toBeGreaterThan(0);
        }
        expect(chapter.beats).toHaveLength(3);
        for (const beat of chapter.beats) {
          expect(beat.id.length).toBeGreaterThan(0);
          expect(beat.indexLabel.length).toBeGreaterThan(0);
          expect(beat.label.length).toBeGreaterThan(0);
        }
      }

      expect(copy.finale.cta.heading.length).toBeGreaterThan(0);
      expect(copy.finale.cta.body.length).toBeGreaterThan(0);
      expect(copy.finale.cta.ctaEnter.length).toBeGreaterThan(0);
      expect(copy.finale.cta.ctaOpen.length).toBeGreaterThan(0);
      expect(copy.finale.footer.tagline.length).toBeGreaterThan(0);
      expect(copy.finale.footer.ctaEnter.length).toBeGreaterThan(0);
      expect(copy.finale.footer.ctaOpen.length).toBeGreaterThan(0);
    }
  });
});
