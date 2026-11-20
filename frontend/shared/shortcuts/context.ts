import { createContext } from 'react';
import type { ShortcutRegistry } from './registry';
import type { ShortcutScope } from './types';

export interface ShortcutContextValue {
  registry: ShortcutRegistry;
  isMac: boolean;
  activateScope: (scope: ShortcutScope) => () => void;
}

export const ShortcutContext = createContext<ShortcutContextValue | null>(null);
