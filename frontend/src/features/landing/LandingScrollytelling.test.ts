import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HeroSection } from './HeroSection';
import { HolographicTeamGrid } from './HolographicTeamGrid';
import { LandingOfficeStage } from './LandingOfficeStage';
import { LandingPage } from './LandingPage';
import { ShieldTrustStage } from './ShieldTrustStage';
import { SignalGraphStage } from './SignalGraphStage';
import { LandingHeaderBar } from './scrollytelling/LandingHeaderBar';
import type { LandingLocale } from './scrollytelling/scrollMath';

const NOOP = () => {};

function assertCleanMarkup(html: string): void {
  expect(html.length).toBeGreaterThan(0);
  expect(html).not.toContain('—');
  expect(html.toLowerCase()).not.toContain('gradient(');
}

describe('LandingScrollytelling SSR & EN/VI experience', () => {
  it('renders LandingPage with all 5 Act IDs, EN/VI toggles, and clean markup', () => {
    const html = renderToStaticMarkup(
      createElement(LandingPage, {
        onSignIn: NOOP,
        isAuthenticated: false,
      }),
    );

    assertCleanMarkup(html);

    for (const actId of [
      'top',
      'act-signals',
      'office-stage',
      'act-shield-trust',
      'act-workforce',
    ]) {
      expect(html).toContain(`id="${actId}"`);
    }

    expect(html).toContain('>EN<');
    expect(html).toContain('>VI<');
    expect(html).toContain('Enter Studio');
    expect(html).toContain('Sign In');
    expect(html).not.toContain('Open Studio');
  });

  it('switches primary CTA state from Enter Studio to Open Studio when authenticated', () => {
    const html = renderToStaticMarkup(
      createElement(LandingPage, {
        onSignIn: NOOP,
        isAuthenticated: true,
        onLaunchConsole: NOOP,
      }),
    );

    assertCleanMarkup(html);
    expect(html).toContain('Open Studio');
    expect(html).not.toContain('Enter Studio');
    expect(html).not.toContain('Sign In');
  });

  it.each<LandingLocale>(['en', 'vi'])(
    'renders HeroSection, SignalGraphStage, LandingOfficeStage, ShieldTrustStage, HolographicTeamGrid, and LandingHeaderBar cleanly in %s under Node 26',
    (locale) => {
      const progressBarRef = createRef<HTMLDivElement>();

      const headerHtml = renderToStaticMarkup(
        createElement(LandingHeaderBar, {
          locale,
          onChangeLocale: NOOP,
          activeAct: 'act-signals',
          onSignIn: NOOP,
          onPrimaryCta: NOOP,
          isAuthenticated: false,
          progressBarRef,
        }),
      );
      assertCleanMarkup(headerHtml);

      const heroHtml = renderToStaticMarkup(
        createElement(HeroSection, {
          locale,
          isAuthenticated: false,
          onPrimaryCta: NOOP,
        }),
      );
      assertCleanMarkup(heroHtml);

      for (const step of [0, 1, 2]) {
        const signalHtml = renderToStaticMarkup(
          createElement(SignalGraphStage, {
            activeStep: step,
            onSelectStep: NOOP,
            locale,
          }),
        );
        assertCleanMarkup(signalHtml);

        const shieldHtml = renderToStaticMarkup(
          createElement(ShieldTrustStage, {
            activeStep: step,
            onSelectStep: NOOP,
            locale,
          }),
        );
        assertCleanMarkup(shieldHtml);
      }

      const officeHtml = renderToStaticMarkup(
        createElement(LandingOfficeStage, {
          locale,
          focusedWorkerSlug: 'red-team-verifier',
          onSelectWorkerSlug: NOOP,
          onLaunchConsole: NOOP,
        }),
      );
      assertCleanMarkup(officeHtml);

      const gridHtml = renderToStaticMarkup(
        createElement(HolographicTeamGrid, {
          locale,
          onFocusWorkerInOffice: NOOP,
        }),
      );
      assertCleanMarkup(gridHtml);

      if (locale === 'en') {
        expect(heroHtml).toContain('Stop Breaches.');
        expect(headerHtml).toContain('Enter Studio');
        expect(gridHtml).toContain('Meet the Eight Specialists');
      } else {
        expect(heroHtml).toContain('Chặn Đứng Lỗ Hổng.');
        expect(headerHtml).toContain('Vào Studio');
        expect(gridHtml).toContain('Gặp Gỡ Tám Chuyên Gia Bảo Mật');
      }
    },
  );
});
