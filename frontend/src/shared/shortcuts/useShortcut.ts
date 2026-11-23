import { useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { ShortcutContext, type ShortcutContextValue } from './context';
import type { ShortcutDefinition, ShortcutScope } from './types';

function useShortcutContext(): ShortcutContextValue {
  const ctx = useContext(ShortcutContext);
  if (!ctx) {
    throw new Error('useShortcut must be used inside a <ShortcutProvider>.');
  }
  return ctx;
}

export function useShortcut(definition: ShortcutDefinition): void {
  const { registry } = useShortcutContext();
  const latestRef = useRef(definition);

  useEffect(() => {
    latestRef.current = definition;
  });

  const keysSignature = Array.isArray(definition.keys)
    ? definition.keys.join('|')
    : definition.keys;

  useEffect(() => {
    const proxy: ShortcutDefinition = {
      id: definition.id,
      keys: definition.keys,
      label: definition.label,
      description: definition.description,
      category: definition.category,
      scope: definition.scope,
      allowInInput: definition.allowInInput,
      enabled: definition.enabled,
      when: () => (latestRef.current.when ? latestRef.current.when() : true),
      handler: (event) => latestRef.current.handler(event),
    };
    return registry.register(proxy);
    // Re-register only when identity or structural metadata changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    registry,
    definition.id,
    keysSignature,
    definition.label,
    definition.description,
    definition.category,
    definition.scope,
    definition.allowInInput,
    definition.enabled,
  ]);
}

export function useShortcutScope(scope: ShortcutScope, active = true): void {
  const { activateScope } = useShortcutContext();

  useEffect(() => {
    if (!active) return;
    return activateScope(scope);
  }, [activateScope, scope, active]);
}

export function useRegisteredShortcuts() {
  const { registry, isMac } = useShortcutContext();
  const groups = useSyncExternalStore(
    registry.subscribe,
    registry.getGroupedByCategory,
    registry.getGroupedByCategory,
  );

  return { groups, isMac };
}
