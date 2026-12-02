import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SettingsPage } from './SettingsPage';

describe('Settings copy (#37)', () => {
  it('removes the secret-blind explainer while retaining profile and AI model sections', () => {
    const html = renderToStaticMarkup(createElement(SettingsPage));

    expect(html).not.toContain('Secret-Blind Execution Boundary');
    expect(html).not.toContain('Provider API keys and GitHub tokens');
    expect(html).not.toContain('backend control plane');
    expect(html).toContain('Available AI Models');
    expect(html).toContain('Loading available models…');
    expect(html).toContain('Agent Team Models &amp; Kill Switch');
    expect(html).toContain('Red Team');
    expect(html).toContain('Blue Team');
    expect(html).toContain('Arbiter');
    expect(html).toContain('Threat Intel');
    expect(html).toContain('Account &amp; Workspace');
    expect(html).toContain('Organization Name');
    expect(html).toContain('Display Name');
  });
});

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
