import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { createReviewPreview } from '../data/reviewPreview';
import { applyReviewCommand, type ReviewResult, type ReviewWorkspace } from '../model/reviewWorkspace';

interface ReviewContextValue {
  state: ReviewWorkspace | null;
  actorId: string;
  canWrite: boolean;
  enable: () => void;
  disable: () => void;
  apply: (command: unknown) => ReviewResult;
}
const ReviewContext = createContext<ReviewContextValue>({
  state: null, actorId: '', canWrite: false, enable: () => undefined, disable: () => undefined,
  apply: () => ({ state: null, message: null, error: 'Synthetic review provider is unavailable.' }),
});

/** Parent keys this provider by authenticated org/principal/session. No persistence or network. */
export function ReviewWorkspaceProvider({ children, actorId, canWrite }: { children: ReactNode; actorId: string; canWrite: boolean }) {
  const current = useRef<ReviewWorkspace | null>(null);
  const [state, setState] = useState<ReviewWorkspace | null>(null);
  const replace = (next: ReviewWorkspace | null) => { current.current = next; setState(next); };
  const value: ReviewContextValue = {
    state, actorId, canWrite,
    enable: () => { if (!current.current) replace(createReviewPreview()); },
    disable: () => replace(null),
    apply: (command) => {
      const result = applyReviewCommand(current.current, command, { id: actorId, canWrite, nowIso: new Date().toISOString() });
      if (result.state !== current.current) {
        replace(result.state);
      }
      return result;
    },
  };
  return <ReviewContext.Provider value={value}>{children}</ReviewContext.Provider>;
}
// Component and hook intentionally share this context-only module.
// eslint-disable-next-line react-refresh/only-export-components
export function useReviewWorkspace() { return useContext(ReviewContext); }
