import { matchesShortcut } from './parser';
import {
  SCOPE_PRIORITY,
  type ShortcutCategory,
  type ShortcutDefinition,
  type ShortcutScope,
} from './types';

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
  };
  if (el.isContentEditable) {
    return true;
  }
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export type ShortcutCategoryGroup = {
  category: ShortcutCategory;
  items: ShortcutDefinition[];
};

export class ShortcutRegistry {
  private readonly shortcuts = new Map<string, ShortcutDefinition>();
  private readonly listeners = new Set<() => void>();
  private cachedGroups: ShortcutCategoryGroup[] | null = null;

  register(definition: ShortcutDefinition): () => void {
    this.shortcuts.set(definition.id, definition);
    this.notify();
    return () => {
      const current = this.shortcuts.get(definition.id);
      if (current === definition) {
        this.shortcuts.delete(definition.id);
        this.notify();
      }
    };
  }

  getAll(): ShortcutDefinition[] {
    return Array.from(this.shortcuts.values());
  }

  getGroupedByCategory = (): ShortcutCategoryGroup[] => {
    if (this.cachedGroups) {
      return this.cachedGroups;
    }

    const groups = new Map<ShortcutCategory, ShortcutDefinition[]>();
    for (const item of this.shortcuts.values()) {
      if (item.enabled === false) continue;
      const list = groups.get(item.category) ?? [];
      list.push(item);
      groups.set(item.category, list);
    }

    const order: ShortcutCategory[] = [
      'Navigation',
      'Workspace',
      'Canvas',
      'Session',
      'General',
    ];

    this.cachedGroups = order
      .filter((category) => groups.has(category))
      .map((category) => ({
        category,
        items: groups.get(category)!,
      }));

    return this.cachedGroups;
  };

  findMatching(
    event: KeyboardEvent,
    activeScopes: ReadonlySet<ShortcutScope>,
    isMac: boolean,
  ): ShortcutDefinition | null {
    const inEditable = isEditableTarget(event.target);

    const candidates = Array.from(this.shortcuts.values())
      .filter((def) => {
        if (def.enabled === false) return false;
        const scope = def.scope ?? 'global';
        if (scope !== 'global' && !activeScopes.has(scope)) {
          return false;
        }
        if (inEditable && !def.allowInInput) {
          return false;
        }
        if (def.when && !def.when()) {
          return false;
        }
        return matchesShortcut(event, def.keys, isMac);
      })
      .sort((a, b) => {
        const prioA = SCOPE_PRIORITY[a.scope ?? 'global'];
        const prioB = SCOPE_PRIORITY[b.scope ?? 'global'];
        return prioB - prioA;
      });

    return candidates[0] ?? null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private notify(): void {
    this.cachedGroups = null;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
