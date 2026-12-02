import { useCallback, useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { WarRoomMessage } from '../../state/warRoomChat';

interface WarRoomScrollOptions {
  scrollRef: RefObject<HTMLDivElement | null>;
  seenIdsRef: RefObject<Set<string>>;
  prevVisibleLastIdRef: RefObject<string | null>;
  initialMountDoneRef: RefObject<boolean>;
  setAtBottom: Dispatch<SetStateAction<boolean>>;
  setUnreadCount: Dispatch<SetStateAction<number>>;
  visibleMessages: readonly WarRoomMessage[];
  atBottom: boolean;
  collapsed: boolean;
  incidentFilter: string;
  roleFilter: string | null;
}

export function useWarRoomScroll({
  scrollRef,
  seenIdsRef,
  prevVisibleLastIdRef,
  initialMountDoneRef,
  setAtBottom,
  setUnreadCount,
  visibleMessages,
  atBottom,
  collapsed,
  incidentFilter,
  roleFilter,
}: WarRoomScrollOptions) {
  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setAtBottom(true);
    setUnreadCount(0);
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance <= 52;
    setAtBottom(nearBottom);
    if (nearBottom) {
      setUnreadCount(0);
    }
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-scroll when pinned to bottom; increment unread counter if scrolled up or minimized.
  useEffect(() => {
    const lastMsg = visibleMessages[visibleMessages.length - 1] ?? null;
    const lastId = lastMsg?.id ?? null;

    if (!initialMountDoneRef.current) {
      initialMountDoneRef.current = true;
      for (const m of visibleMessages) seenIdsRef.current.add(m.id);
      prevVisibleLastIdRef.current = lastId;
      requestAnimationFrame(() => scrollToBottom('instant'));
      return;
    }

    let newlyArrived = 0;
    for (const m of visibleMessages) {
      if (!seenIdsRef.current.has(m.id)) {
        seenIdsRef.current.add(m.id);
        newlyArrived += 1;
      }
    }

    const tailChanged = lastId !== prevVisibleLastIdRef.current;
    prevVisibleLastIdRef.current = lastId;

    if (!tailChanged && newlyArrived === 0) return;

    if (!collapsed && atBottom) {
      requestAnimationFrame(() => scrollToBottom('smooth'));
    } else if (newlyArrived > 0) {
      queueMicrotask(() => {
        setUnreadCount((c) => c + newlyArrived);
      });
    }
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atBottom, collapsed, scrollToBottom, visibleMessages]);

  // Snap to bottom when filter changes or panel re-opens while near bottom.
  useEffect(() => {
    if (!collapsed && atBottom) {
      requestAnimationFrame(() => scrollToBottom('smooth'));
    }
  }, [atBottom, collapsed, incidentFilter, roleFilter, scrollToBottom]);

  return { scrollToBottom, handleScroll };
}
