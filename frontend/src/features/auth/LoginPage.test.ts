import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LoginPage } from './LoginPage';

const LEGACY_TOKENS = ['#f97316', '#fb923c', '#fdba74', '#8898b3', '#556781', '#0a1020', 'Imagine The'];

describe('LoginPage synchronized design system', () => {
  it('uses Floating Capsule Islands & Monochrome Zinc tokens without legacy orange/navy colors', () => {
    const html = renderToStaticMarkup(createElement(LoginPage));

    expect(html).toContain('af-spatial-canvas');
    expect(html).toContain('af-island');
    expect(html).toContain('af-capsule-input');
    expect(html).toContain('rounded-full');

    for (const token of LEGACY_TOKENS) {
      expect(html).not.toContain(token);
    }
  });

  it('keeps the left column mascot-only without editorial headline or proof chips', () => {
    const html = renderToStaticMarkup(createElement(LoginPage));

    expect(html).not.toContain('Found in minutes.');
    expect(html).not.toContain('Signed by humans.');
    expect(html).not.toContain('Docker --network=none');
    expect(html).not.toContain('0 unsigned actions');
    expect(html).not.toContain('workers on shift');
    expect(html).not.toContain('FPT SSO');
    expect(html).toContain('Security Console');
    expect(html).toContain('Google');
    expect(html).toContain('GitHub');
    expect(html).not.toContain('Back to home');

    const withBack = renderToStaticMarkup(
      createElement(LoginPage, { onBackToHome: () => undefined }),
    );
    expect(withBack).toContain('Back to home');
  });

  it('renders Admin Portal context copy when isAdminContext is true', () => {
    const html = renderToStaticMarkup(
      createElement(LoginPage, { onBackToHome: () => undefined, isAdminContext: true }),
    );

    expect(html).toContain('Admin Portal');
    expect(html).toContain('Organization admin credentials required');
    expect(html).not.toContain('Govern models.');
    expect(html).not.toContain('Guard every key.');
  });
});
