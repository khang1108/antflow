import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { redTeamV2Api } from '@/shared/api/redTeamV2Api';
import { createReviewPreview } from '../data/reviewPreview';
import { applyReviewCommand, type ReviewResult, type ReviewWorkspace } from '../model/reviewWorkspace';

function syncCommandToBackend(command: unknown): void {
  if (!command || typeof command !== 'object') return;
  const cmd = command as Record<string, unknown>;
  const type = typeof cmd.type === 'string' ? cmd.type : '';
  const id = typeof cmd.id === 'string' ? cmd.id : '';
  const targetId = typeof cmd.targetId === 'string' ? cmd.targetId : '';
  const reason = typeof cmd.reason === 'string' ? cmd.reason : undefined;

  switch (type) {
    case 'vex_review':
      if (id) void redTeamV2Api.reviewVex(id, { decision: 'reviewed', reason }).catch(() => undefined);
      break;
    case 'skill_regression':
      if (id) void redTeamV2Api.runSkillRegression(id).catch(() => undefined);
      break;
    case 'skill_decide':
      if (id && (cmd.decision === 'approved' || cmd.decision === 'rejected')) {
        void redTeamV2Api
          .decideSkillVersion(id, cmd.decision === 'approved' ? 'approve' : 'reject', {
            reason,
            acknowledged: Boolean(cmd.acknowledged),
          })
          .catch(() => undefined);
      }
      break;
    case 'roe_save':
      if (targetId) void redTeamV2Api.putRulesOfEngagement(targetId, cmd).catch(() => undefined);
      break;
    case 'invariant_add':
      if (targetId && typeof cmd.title === 'string' && typeof cmd.expression === 'string') {
        void redTeamV2Api.createInvariant(targetId, { title: cmd.title, expression: cmd.expression }).catch(() => undefined);
      }
      break;
    case 'invariant_remove':
      if (id) void redTeamV2Api.deleteInvariant(id).catch(() => undefined);
      break;
    case 'missed_bug_add':
      if (targetId && typeof cmd.title === 'string') {
        void redTeamV2Api.createMissedBug(targetId, { title: cmd.title, notes: typeof cmd.notes === 'string' ? cmd.notes : undefined }).catch(() => undefined);
      }
      break;
    case 'feedback_submit':
      if (id && typeof cmd.verdict === 'string') {
        void redTeamV2Api.submitIncidentFeedback(id, { verdict: cmd.verdict, note: typeof cmd.note === 'string' ? cmd.note : undefined }).catch(() => undefined);
      }
      break;
  }
}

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
        if (!result.error) syncCommandToBackend(command);
      }
      return result;
    },
  };
  return <ReviewContext.Provider value={value}>{children}</ReviewContext.Provider>;
}
// Component and hook intentionally share this context-only module.
// eslint-disable-next-line react-refresh/only-export-components
export function useReviewWorkspace() { return useContext(ReviewContext); }
