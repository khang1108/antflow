import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@/shared/lib/cn';
import type { WarRoomChatPanelProps } from './war-room/types';
import { useWarRoomMessages } from './war-room/useWarRoomMessages';
import { useWarRoomScroll } from './war-room/useWarRoomScroll';
import { WarRoomLauncher } from './war-room/WarRoomLauncher';
import { WarRoomHeader } from './war-room/WarRoomHeader';
import { WarRoomFilters } from './war-room/WarRoomFilters';
import { WarRoomMessageStream } from './war-room/WarRoomMessageStream';
import { WarRoomFooter } from './war-room/WarRoomFooter';

/**
 * SOC War Room Group Chat (Spec v6.2 §6.9):
 * Compact right-anchored Telegram-style group channel projecting redacted 1-way SSE runtime_events
 * across the 8 SOC digital workers, with consecutive sender grouping, chibi avatars, reply quotes,
 * inline timestamps + checkmarks, typing indicators, and compositor-driven transitions.
 */
export function WarRoomChatPanel({
  messages,
  trackedIncidents,
  roleFilter,
  onClearRoleFilter,
  onSelectRoleFilter,
  onOpenIncident,
  workers = [],
  activityByRole = {},
  connectionState = 'live',
  inspectorOpen = false,
}: WarRoomChatPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [incidentFilter, setIncidentFilter] = useState<string>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [atBottom, setAtBottom] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [desktopShiftPx, setDesktopShiftPx] = useState(0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const prevVisibleLastIdRef = useRef<string | null>(null);
  const initialMountDoneRef = useRef(false);

  // Shift left smoothly on desktop (>= 1024px) when OfficeInspectorPanel is open on the right.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => {
      setDesktopShiftPx(inspectorOpen && mq.matches ? -404 : 0);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [inspectorOpen]);

  const { workerByRole, activeWorkingAgents, visibleMessages, sections } = useWarRoomMessages(
    { workers, activityByRole, messages, roleFilter }, incidentFilter, searchQuery,
  );

  const { scrollToBottom, handleScroll } = useWarRoomScroll({
    scrollRef, seenIdsRef, prevVisibleLastIdRef, initialMountDoneRef,
    setAtBottom, setUnreadCount, visibleMessages, atBottom, collapsed, incidentFilter, roleFilter,
  });

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  const dockStyle = useMemo<CSSProperties>(
    () => ({
      transform: `translate3d(${desktopShiftPx}px, 0, 0)`,
    }),
    [desktopShiftPx],
  );

  const isReconnecting =
    connectionState === 'reconnecting' || connectionState === 'disconnected';

  const headerSubtitle = useMemo(() => {
    if (isReconnecting) return 'reconnecting stream…';
    if (activeWorkingAgents.length === 1) {
      return `${activeWorkingAgents[0]!.roleTitle} is active…`;
    }
    if (activeWorkingAgents.length > 1) {
      return `${activeWorkingAgents.length} agents collaborating…`;
    }
    return workers.length > 0
      ? `${workers.length} active · ${trackedIncidents.length} tracked`
      : `${trackedIncidents.length} tracked`;
  }, [activeWorkingAgents, isReconnecting, trackedIncidents.length, workers.length]);

  const handleToggleRole = (roleTitle: string) => {
    if (!onSelectRoleFilter) return;
    if (roleFilter === roleTitle) {
      onClearRoleFilter();
    } else {
      onSelectRoleFilter(roleTitle);
    }
  };

  return (
    <div
      style={dockStyle}
      className="war-room-dock pointer-events-none absolute inset-y-3 right-3 z-20 w-[calc(100%-1.5rem)] sm:w-[23.75rem]"
    >
      <WarRoomLauncher
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        setUnreadCount={setUnreadCount}
        isReconnecting={isReconnecting}
        messageCount={visibleMessages.length}
        unreadCount={unreadCount}
      />

      {/* Compact Right-Anchored War Room Chat Window */}
      <aside
        data-testid="soc-war-room-chat"
        data-state={collapsed ? 'collapsed' : 'open'}
        aria-label="SOC War Room Group Chat"
        aria-hidden={collapsed}
        className={cn(
          'war-room-window af-island absolute right-0 bottom-0 flex h-[min(29.5rem,calc(100%-3rem))] w-full flex-col overflow-hidden bg-[rgba(17,17,21,0.94)] text-zinc-100',
          collapsed ? 'pointer-events-none' : 'pointer-events-auto',
        )}
      >
        <WarRoomHeader
          isReconnecting={isReconnecting}
          activeAgentCount={activeWorkingAgents.length}
          headerSubtitle={headerSubtitle}
          searchOpen={searchOpen}
          setSearchOpen={setSearchOpen}
          setSearchQuery={setSearchQuery}
          setCollapsed={setCollapsed}
        />

        <WarRoomFilters
          incidentFilter={incidentFilter}
          setIncidentFilter={setIncidentFilter}
          trackedIncidents={trackedIncidents}
          roleFilter={roleFilter}
          onClearRoleFilter={onClearRoleFilter}
          searchOpen={searchOpen}
          searchInputRef={searchInputRef}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
        />

        <WarRoomMessageStream
          scrollRef={scrollRef}
          handleScroll={handleScroll}
          sections={sections}
          searchQuery={searchQuery}
          roleFilter={roleFilter}
          incidentFilter={incidentFilter}
          activeWorkingAgents={activeWorkingAgents}
          workerByRole={workerByRole}
          handleToggleRole={handleToggleRole}
          onOpenIncident={onOpenIncident}
          visibleMessages={visibleMessages}
          atBottom={atBottom}
          scrollToBottom={scrollToBottom}
          unreadCount={unreadCount}
        />

        <WarRoomFooter
          messageCount={visibleMessages.length}
          roleFilter={roleFilter}
          incidentFilter={incidentFilter}
          searchQuery={searchQuery}
          setIncidentFilter={setIncidentFilter}
          setSearchQuery={setSearchQuery}
          onClearRoleFilter={onClearRoleFilter}
        />
      </aside>
    </div>
  );
}
