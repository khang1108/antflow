import { useEffect, useRef, type FocusEvent } from 'react';
import { markUiMotionActive } from '@/shared/lib/uiMotionGate';

const ROSTER_HOVER_LEAVE_DELAY_MS = 90;

function applyRosterExpandedDom(el: HTMLElement | null, expanded: boolean): void {
  if (!el) return;
  const prev = el.dataset.expanded === 'true';
  el.dataset.expanded = expanded ? 'true' : 'false';
  if (prev !== expanded) {
    markUiMotionActive(240);
  }
}

export function useRosterRail(pinnedOpen: boolean, searchFocused: boolean, search: string, statusFilter: string) {
  const rosterRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);
  const focusInsideRef = useRef(false);
  const pinnedOpenRef = useRef(pinnedOpen);
  const searchActiveRef = useRef(false);

  const forcedExpanded = pinnedOpen || searchFocused || search.trim().length > 0;
  const hasActiveFilter = statusFilter !== 'all' || search.trim().length > 0;

  const syncDomExpanded = () => {
    const expanded =
      pinnedOpenRef.current ||
      pointerInsideRef.current ||
      focusInsideRef.current ||
      searchActiveRef.current;
    applyRosterExpandedDom(rosterRef.current, expanded);
  };

  const clearLeaveTimer = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  useEffect(() => clearLeaveTimer, []);

  useEffect(() => {
    const searchActive = searchFocused || search.trim().length > 0;
    pinnedOpenRef.current = pinnedOpen;
    searchActiveRef.current = searchActive;
    const expanded =
      pinnedOpen ||
      pointerInsideRef.current ||
      focusInsideRef.current ||
      searchActive;
    applyRosterExpandedDom(rosterRef.current, expanded);
  }, [pinnedOpen, searchFocused, search]);

  const scheduleCollapse = () => {
    clearLeaveTimer();
    leaveTimerRef.current = window.setTimeout(() => {
      syncDomExpanded();
      leaveTimerRef.current = null;
    }, ROSTER_HOVER_LEAVE_DELAY_MS);
  };

  const handlePointerEnter = () => {
    pointerInsideRef.current = true;
    clearLeaveTimer();
    syncDomExpanded();
  };

  const handlePointerLeave = () => {
    pointerInsideRef.current = false;
    scheduleCollapse();
  };

  const handleFocusCapture = () => {
    focusInsideRef.current = true;
    clearLeaveTimer();
    syncDomExpanded();
  };

  const handleBlurCapture = (event: FocusEvent<HTMLElement>) => {
    const nextFocused = event.relatedTarget as Node | null;
    if (event.currentTarget.contains(nextFocused)) return;
    focusInsideRef.current = false;
    if (!pointerInsideRef.current) {
      scheduleCollapse();
    }
  };

  return {
    rosterRef, searchInputRef, forcedExpanded, hasActiveFilter,
    handlePointerEnter, handlePointerLeave, handleFocusCapture, handleBlurCapture,
  };
}
