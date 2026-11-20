const MODIFIER_ALIASES: Record<string, string> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  option: 'alt',
  shift: 'shift',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  super: 'meta',
};

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  escape: 'escape',
  space: ' ',
  spacebar: ' ',
  return: 'enter',
  enter: 'enter',
  del: 'delete',
  delete: 'delete',
  bs: 'backspace',
  backspace: 'backspace',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
};

export function isMacPlatform(platform?: string): boolean {
  const target =
    platform ??
    (typeof navigator !== 'undefined' ? navigator.platform : '');
  return /mac|iphone|ipad|ipod/i.test(target);
}

function sortModifiers(mods: Set<string>): string[] {
  const order = ['ctrl', 'alt', 'shift', 'meta'];
  return order.filter((m) => mods.has(m));
}

export function normalizeCombo(combo: string, isMac: boolean): string {
  const parts = combo
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  const mods = new Set<string>();
  let key = '';

  for (const part of parts) {
    if (part === 'mod') {
      mods.add(isMac ? 'meta' : 'ctrl');
      continue;
    }
    const modAlias = MODIFIER_ALIASES[part];
    if (modAlias) {
      mods.add(modAlias);
      continue;
    }
    key = KEY_ALIASES[part] ?? part;
  }

  return [...sortModifiers(mods), key].filter(Boolean).join('+');
}

export function eventToCanonicalCombo(event: KeyboardEvent): string {
  const mods = new Set<string>();
  if (event.ctrlKey) mods.add('ctrl');
  if (event.altKey) mods.add('alt');
  if (event.shiftKey) mods.add('shift');
  if (event.metaKey) mods.add('meta');

  const rawKey = event.key.toLowerCase();
  const key = KEY_ALIASES[rawKey] ?? rawKey;

  // Ignore standalone modifier key presses
  if (key === 'control' || key === 'shift' || key === 'alt' || key === 'meta') {
    return '';
  }

  // For shifted punctuation like '?' or '!' without ctrl/alt/meta, match directly on key
  if (
    mods.size === 1 &&
    mods.has('shift') &&
    key.length === 1 &&
    !/^[a-z0-9]$/.test(key)
  ) {
    return key;
  }

  return [...sortModifiers(mods), key].join('+');
}

export function matchesShortcut(
  event: KeyboardEvent,
  keys: string | string[],
  isMac: boolean,
): boolean {
  const eventCombo = eventToCanonicalCombo(event);
  if (!eventCombo) return false;

  const list = Array.isArray(keys) ? keys : [keys];
  return list.some((combo) => normalizeCombo(combo, isMac) === eventCombo);
}

export function formatShortcutKeys(combo: string, isMac: boolean): string[] {
  return combo
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (lower === 'mod') return isMac ? '⌘' : 'Ctrl';
      if (lower === 'ctrl' || lower === 'control') return isMac ? '⌃' : 'Ctrl';
      if (lower === 'alt' || lower === 'option') return isMac ? '⌥' : 'Alt';
      if (lower === 'shift') return isMac ? '⇧' : 'Shift';
      if (lower === 'meta' || lower === 'cmd' || lower === 'command') {
        return isMac ? '⌘' : 'Win';
      }
      if (lower === 'escape' || lower === 'esc') return 'Esc';
      if (lower === 'enter' || lower === 'return') return '↵';
      if (lower === 'space') return 'Space';
      return part.length === 1 ? part.toUpperCase() : part;
    });
}
