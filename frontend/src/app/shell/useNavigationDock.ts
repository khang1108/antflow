import { useShortcut } from '@/shared/shortcuts';
import { type AppRoute } from '@/store/useAppStore';
import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { applyDockExpandedDom, DOCK_HOVER_LEAVE_DELAY_MS, DOCK_PINNED_STORAGE_KEY, readInitialDockPinned } from './shellHelpers';

export function useNavigationDock(setRoute: (route: AppRoute) => void) {
  const [dockPinned, setDockPinned] = useState<boolean>(readInitialDockPinned);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const dockRef = useRef<HTMLElement | null>(null);
  const dockLeaveTimerRef = useRef<number | null>(null);
  const dockPointerInsideRef = useRef(false);
  const dockPinnedRef = useRef(dockPinned);
  const dockFocusInsideRef = useRef(false);

  const syncDockDomExpanded = () => {
    const expanded =
      dockPinnedRef.current || dockPointerInsideRef.current || dockFocusInsideRef.current;
    applyDockExpandedDom(dockRef.current, expanded);
  };

  const clearDockLeaveTimer = () => {
    if (dockLeaveTimerRef.current !== null) {
      window.clearTimeout(dockLeaveTimerRef.current);
      dockLeaveTimerRef.current = null;
    }
  };

  useEffect(() => clearDockLeaveTimer, []);

  useEffect(() => {
    dockPinnedRef.current = dockPinned;
    const expanded =
      dockPinned || dockPointerInsideRef.current || dockFocusInsideRef.current;
    applyDockExpandedDom(dockRef.current, expanded);
    try {
      localStorage.setItem(DOCK_PINNED_STORAGE_KEY, String(dockPinned));
    } catch {
      // Ignore storage errors
    }
  }, [dockPinned]);

  useShortcut({
    id: 'sidebar.toggle',
    keys: 'Mod+B',
    label: 'Toggle Navigation Dock',
    description: 'Pin or unpin the floating navigation dock',
    category: 'Navigation',
    scope: 'global',
    handler: () => setDockPinned((prev) => !prev),
  });

  const scheduleDockCollapse = () => {
    clearDockLeaveTimer();
    dockLeaveTimerRef.current = window.setTimeout(() => {
      syncDockDomExpanded();
      dockLeaveTimerRef.current = null;
    }, DOCK_HOVER_LEAVE_DELAY_MS);
  };

  const handleDockPointerEnter = () => {
    dockPointerInsideRef.current = true;
    clearDockLeaveTimer();
    syncDockDomExpanded();
  };

  const handleDockPointerLeave = () => {
    dockPointerInsideRef.current = false;
    scheduleDockCollapse();
  };

  const handleDockFocusCapture = (event: FocusEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target && !target.matches(':focus-visible')) return;
    dockFocusInsideRef.current = true;
    clearDockLeaveTimer();
    syncDockDomExpanded();
  };

  const handleDockBlurCapture = (event: FocusEvent<HTMLElement>) => {
    const nextFocused = event.relatedTarget as Node | null;
    if (event.currentTarget.contains(nextFocused)) return;
    dockFocusInsideRef.current = false;
    if (!dockPointerInsideRef.current) {
      scheduleDockCollapse();
    }
  };

  const handleNavigate = (nextRoute: AppRoute) => {
    setRoute(nextRoute);
    setMobileMenuOpen(false);
    dockFocusInsideRef.current = false;
    if (dockRef.current?.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };
  return {
    dockPinned,
    dockRef,
    handleDockPointerEnter,
    handleDockPointerLeave,
    handleDockFocusCapture,
    handleDockBlurCapture,
    handleNavigate,
    setDockPinned,
    mobileMenuOpen,
    setMobileMenuOpen,
  };
}
