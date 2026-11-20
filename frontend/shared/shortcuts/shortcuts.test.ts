import { describe, expect, it, vi } from 'vitest';
import { formatShortcutKeys, matchesShortcut, normalizeCombo } from './parser';
import { ShortcutRegistry } from './registry';
import type { ShortcutScope } from './types';

function makeKeyboardEvent(
  init: {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    target?: EventTarget | null;
  },
): KeyboardEvent {
  return {
    key: init.key,
    ctrlKey: Boolean(init.ctrlKey),
    metaKey: Boolean(init.metaKey),
    shiftKey: Boolean(init.shiftKey),
    altKey: Boolean(init.altKey),
    target: init.target ?? null,
  } as unknown as KeyboardEvent;
}

describe('shared/shortcuts parser', () => {
  it('normalizes Mod to ctrl on Linux/Windows and meta on macOS', () => {
    expect(normalizeCombo('Mod+K', false)).toBe('ctrl+k');
    expect(normalizeCombo('Mod+K', true)).toBe('meta+k');
    expect(normalizeCombo('Mod+Shift+P', false)).toBe('ctrl+shift+p');
  });

  it('matches KeyboardEvent against Mod+K and shifted punctuation like ?', () => {
    const ctrlK = makeKeyboardEvent({ key: 'k', ctrlKey: true });
    expect(matchesShortcut(ctrlK, 'Mod+K', false)).toBe(true);
    expect(matchesShortcut(ctrlK, 'Mod+K', true)).toBe(false);

    const questionMark = makeKeyboardEvent({ key: '?', shiftKey: true });
    expect(matchesShortcut(questionMark, '?', false)).toBe(true);
  });

  it('formats shortcut tokens for display', () => {
    expect(formatShortcutKeys('Mod+K', false)).toEqual(['Ctrl', 'K']);
    expect(formatShortcutKeys('Mod+K', true)).toEqual(['⌘', 'K']);
    expect(formatShortcutKeys('Escape', false)).toEqual(['Esc']);
  });
});

describe('shared/shortcuts ShortcutRegistry', () => {
  it('prioritizes higher scopes (modal > canvas > global)', () => {
    const registry = new ShortcutRegistry();
    const globalEsc = vi.fn();
    const modalEsc = vi.fn();

    registry.register({
      id: 'global.esc',
      keys: 'Escape',
      label: 'Global Escape',
      category: 'General',
      scope: 'global',
      handler: globalEsc,
    });
    registry.register({
      id: 'modal.esc',
      keys: 'Escape',
      label: 'Close Modal',
      category: 'General',
      scope: 'modal',
      handler: modalEsc,
    });

    const escEvent = makeKeyboardEvent({ key: 'Escape' });

    const onlyGlobal = registry.findMatching(
      escEvent,
      new Set<ShortcutScope>(['global']),
      false,
    );
    expect(onlyGlobal?.id).toBe('global.esc');

    const withModal = registry.findMatching(
      escEvent,
      new Set<ShortcutScope>(['global', 'modal']),
      false,
    );
    expect(withModal?.id).toBe('modal.esc');
  });

  it('skips shortcuts inside editable inputs unless allowInInput is true', () => {
    const registry = new ShortcutRegistry();
    registry.register({
      id: 'nav.help',
      keys: '?',
      label: 'Help',
      category: 'General',
      handler: vi.fn(),
    });
    registry.register({
      id: 'palette.open',
      keys: 'Mod+K',
      label: 'Command Palette',
      category: 'General',
      allowInInput: true,
      handler: vi.fn(),
    });

    const inputTarget = { tagName: 'INPUT' } as unknown as EventTarget;
    const scopes = new Set<ShortcutScope>(['global']);

    expect(
      registry.findMatching(
        makeKeyboardEvent({ key: '?', shiftKey: true, target: inputTarget }),
        scopes,
        false,
      ),
    ).toBeNull();

    expect(
      registry.findMatching(
        makeKeyboardEvent({ key: 'k', ctrlKey: true, target: inputTarget }),
        scopes,
        false,
      )?.id,
    ).toBe('palette.open');
  });

  it('respects when() guard and unregister cleanup', () => {
    const registry = new ShortcutRegistry();
    let allow = false;
    const unregister = registry.register({
      id: 'canvas.test',
      keys: 'Mod+Enter',
      label: 'Test Flow',
      category: 'Canvas',
      when: () => allow,
      handler: vi.fn(),
    });

    const event = makeKeyboardEvent({ key: 'Enter', ctrlKey: true });
    const scopes = new Set<ShortcutScope>(['global']);

    expect(registry.findMatching(event, scopes, false)).toBeNull();
    allow = true;
    expect(registry.findMatching(event, scopes, false)?.id).toBe('canvas.test');

    unregister();
    expect(registry.findMatching(event, scopes, false)).toBeNull();
  });
});
