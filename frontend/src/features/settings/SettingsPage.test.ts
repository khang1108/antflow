import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SettingsPage } from './SettingsPage';

describe('Settings account actions (#36)', () => {
  it('keeps profile and local-data controls but leaves logout to the account menu', () => {
    const html = renderToStaticMarkup(createElement(SettingsPage));
    const buttonLabels = Array.from(html.matchAll(/<button\b[^>]*>(.*?)<\/button>/gs),
      (match) => (match[1] ?? '').replace(/<[^>]+>/g, '').trim());

    expect(buttonLabels).not.toContain('Sign out');
    expect(buttonLabels).not.toContain('Log out');
    expect(buttonLabels).toContain('Save profile');
    expect(buttonLabels).toContain('Clear local data');
    expect(html).toContain('Account &amp; Workspace');
  });
});
