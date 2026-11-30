import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ShortcutProvider } from '@/shared/shortcuts';
import { AppShell } from './AppShell';

describe('AppShell account navigation (#36)', () => {
  it('keeps the account and notification triggers without a duplicate Settings shortcut', () => {
    const html = renderToStaticMarkup(createElement(ShortcutProvider, {
      children: createElement(AppShell, { children: 'Workspace content' }),
    }));

    expect(html).not.toContain('aria-label="Settings"');
    expect(html).toContain('aria-label="Account menu"');
    expect(html).toContain('aria-label="Notifications"');
    expect(html).toContain('Workspace content');
  });
});
