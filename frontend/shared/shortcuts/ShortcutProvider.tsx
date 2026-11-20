import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ShortcutContext, type ShortcutContextValue } from './context';
import { isMacPlatform } from './parser';
import { ShortcutRegistry } from './registry';
import type { ShortcutScope } from './types';

export interface ShortcutProviderProps {
  children: ReactNode;
  registry?: ShortcutRegistry;
}

export function ShortcutProvider({
  children,
  registry: externalRegistry,
}: ShortcutProviderProps) {
  const [registry] = useState(() => externalRegistry ?? new ShortcutRegistry());
  const isMac = useMemo(() => isMacPlatform(), []);
  const scopeCountsRef = useRef<Map<ShortcutScope, number>>(new Map());

  const activateScope = useCallback((scope: ShortcutScope) => {
    const counts = scopeCountsRef.current;
    counts.set(scope, (counts.get(scope) ?? 0) + 1);
    return () => {
      const next = (counts.get(scope) ?? 1) - 1;
      if (next <= 0) {
        counts.delete(scope);
      } else {
        counts.set(scope, next);
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      const activeScopes = new Set<ShortcutScope>(['global']);
      for (const [scope, count] of scopeCountsRef.current.entries()) {
        if (count > 0) {
          activeScopes.add(scope);
        }
      }

      const matched = registry.findMatching(event, activeScopes, isMac);
      if (!matched) {
        return;
      }

      event.preventDefault();
      matched.handler(event);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [registry, isMac]);

  const value = useMemo<ShortcutContextValue>(
    () => ({ registry, isMac, activateScope }),
    [registry, isMac, activateScope],
  );

  return (
    <ShortcutContext.Provider value={value}>{children}</ShortcutContext.Provider>
  );
}
