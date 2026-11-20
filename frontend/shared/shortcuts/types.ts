export type ShortcutScope = 'global' | 'canvas' | 'sessions' | 'palette' | 'modal';

export type ShortcutCategory =
  | 'Navigation'
  | 'Workspace'
  | 'Canvas'
  | 'Session'
  | 'General';

export const SCOPE_PRIORITY: Record<ShortcutScope, number> = {
  modal: 500,
  palette: 400,
  sessions: 300,
  canvas: 200,
  global: 100,
};

export interface ShortcutDefinition {
  id: string;
  keys: string | string[];
  label: string;
  description?: string;
  category: ShortcutCategory;
  scope?: ShortcutScope;
  allowInInput?: boolean;
  enabled?: boolean;
  when?: () => boolean;
  handler: (event: KeyboardEvent) => void;
}
