import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  CheckCheck,
  ChevronDown,
  MessageSquare,
  Radio,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { ConnectionState, OfficeWorker } from '../model/types';
import type {
  IncidentActivityMeta,
  WorkerIncidentActivity,
} from '../state/incidentActivity';
import {
  groupWarRoomMessages,
  type WarRoomMessage,
  type WarRoomTone,
} from '../state/warRoomChat';

interface WarRoomChatPanelProps {
  messages: readonly WarRoomMessage[];
  trackedIncidents: readonly IncidentActivityMeta[];
  roleFilter: string | null;
  onClearRoleFilter: () => void;
  onSelectRoleFilter?: (roleTitle: string | null) => void;
  onOpenIncident: (incidentId: string) => void;
  workers?: readonly OfficeWorker[];
  activityByRole?: Readonly<Record<string, WorkerIncidentActivity>>;
  connectionState?: ConnectionState;
  inspectorOpen?: boolean;
}

const ROLE_NAME_COLOR: Readonly<Record<string, string>> = {
  'Threat Intel Analyst': '#38bdf8',
  'Triage & Hunt Analyst': '#fbbf24',
  'Recon & Threat Modeler': '#2dd4bf',
  'Red Team Operator': '#fb7185',
  'Blue Team Engineer': '#34d399',
  'Containment Officer': '#fbbf24',
  'Security Gatekeeper': '#38bdf8',
  Arbiter: '#e4e4e7',
};

const ROLE_FALLBACK_INITIALS: Readonly<Record<string, string>> = {
  'Threat Intel Analyst': 'TI',
  'Triage & Hunt Analyst': 'TH',
  'Recon & Threat Modeler': 'RT',
  'Red Team Operator': 'RO',
  'Blue Team Engineer': 'BT',
  'Containment Officer': 'CO',
  'Security Gatekeeper': 'SG',
  Arbiter: 'AR',
};

const TONE_QUOTE_ACCENT: Readonly<
  Record<WarRoomTone, { bar: string; title: string; tick: string }>
> = {
  info: {
    bar: 'bg-zinc-400',
    title: 'text-zinc-200',
    tick: 'text-sky-400/80',
  },
  action: {
    bar: 'bg-sky-400',
    title: 'text-sky-300',
    tick: 'text-sky-400',
  },
  warn: {
    bar: 'bg-amber-400',
    title: 'text-amber-300',
    tick: 'text-amber-400',
  },
  success: {
    bar: 'bg-emerald-400',
    title: 'text-emerald-300',
    tick: 'text-emerald-400',
  },
  danger: {
    bar: 'bg-rose-400',
    title: 'text-rose-300',
    tick: 'text-rose-400',
  },
};

function shortIncidentRef(incidentId: string): string {
  return incidentId.length > 18 ? `${incidentId.slice(0, 16)}…` : incidentId;
}

function formatBubbleTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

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

  const workerByRole = useMemo(() => {
    const map = new Map<string, OfficeWorker>();
    for (const w of workers) {
      if (!map.has(w.role)) map.set(w.role, w);
    }
    return map;
  }, [workers]);

  const activeWorkingAgents = useMemo(() => {
    const list: Array<{ roleTitle: string; label: string }> = [];
    for (const w of workers) {
      if (w.status === 'working' || w.status === 'collaborating') {
        list.push({
          roleTitle: w.role,
          label: w.activityLabel || 'analyzing…',
        });
      }
    }
    if (list.length === 0) {
      for (const act of Object.values(activityByRole)) {
        if (act.status === 'working' || act.status === 'collaborating') {
          list.push({ roleTitle: 'SOC Agent', label: act.label });
        }
      }
    }
    return list;
  }, [activityByRole, workers]);

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if (incidentFilter !== 'all' && m.incidentId !== incidentFilter) return false;
      if (roleFilter && m.roleTitle !== roleFilter) return false;
      if (q) {
        const hay = `${m.roleTitle} ${m.text} ${m.incidentTitle} ${m.incidentId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [incidentFilter, messages, roleFilter, searchQuery]);

  const sections = useMemo(
    () => groupWarRoomMessages(visibleMessages),
    [visibleMessages],
  );

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setAtBottom(true);
    setUnreadCount(0);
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
  }, [atBottom, collapsed, scrollToBottom, visibleMessages]);

  // Snap to bottom when filter changes or panel re-opens while near bottom.
  useEffect(() => {
    if (!collapsed && atBottom) {
      requestAnimationFrame(() => scrollToBottom('smooth'));
    }
  }, [atBottom, collapsed, incidentFilter, roleFilter, scrollToBottom]);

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
    const memberCount = workers.length > 0 ? workers.length : 8;
    return `${memberCount} members · ${trackedIncidents.length} tracked`;
  }, [activeWorkingAgents, isReconnecting, trackedIncidents.length, workers.length]);

  const handleToggleRole = (roleTitle: string) => {
    if (!onSelectRoleFilter) return;
    if (roleFilter === roleTitle) {
      onClearRoleFilter();
    } else {
      onSelectRoleFilter(roleTitle);
    }
  };

  let runningAnimIdx = 0;

  return (
    <div
      style={dockStyle}
      className="war-room-dock pointer-events-none absolute inset-y-3 right-3 z-20 w-[calc(100%-1.5rem)] sm:w-[23.75rem]"
    >
      {/* Minimized Floating Pill Launcher (Bottom-Right) */}
      <button
        type="button"
        data-testid="soc-war-room-toggle"
        data-state={collapsed ? 'visible' : 'hidden'}
        aria-hidden={!collapsed}
        tabIndex={collapsed ? 0 : -1}
        onClick={() => {
          setCollapsed(false);
          setUnreadCount(0);
        }}
        className="war-room-launcher pointer-events-auto absolute right-0 bottom-0 inline-flex items-center gap-2.5 rounded-full border border-[rgba(63,63,70,0.55)] bg-[rgba(17,17,21,0.94)] py-2 pr-3.5 pl-2.5 text-xs font-medium text-zinc-100 shadow-[0_18px_42px_-14px_rgba(0,0,0,0.58)] backdrop-blur-[18px] hover:border-zinc-500/70 hover:bg-[#191920] active:scale-[0.97]"
      >
        <span className="relative grid h-7 w-7 place-items-center rounded-full bg-[#1c1c24] text-sky-300 ring-1 ring-[#2c2c35]">
          <MessageSquare className="h-3.5 w-3.5" />
          <span
            className={cn(
              'absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#111115]',
              isReconnecting ? 'bg-amber-400' : 'bg-emerald-400',
            )}
          />
        </span>
        <span className="font-semibold tracking-tight">SOC War Room</span>
        <span className="rounded-full bg-[#1e1e26] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300 tabular-nums">
          {visibleMessages.length}
        </span>
        {unreadCount > 0 && (
          <span className="rounded-full bg-sky-400 px-1.5 py-0.5 font-mono text-[0.65rem] font-bold text-zinc-950 tabular-nums">
            +{unreadCount}
          </span>
        )}
      </button>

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
        {/* War Room Group Header */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] bg-[rgba(17,17,21,0.94)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#1b1b23] text-sky-300 ring-1 ring-[#2c2c35]">
              <Radio className="h-4 w-4" />
              <span
                className={cn(
                  'absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-[#111115]',
                  isReconnecting ? 'bg-amber-400' : 'bg-emerald-400',
                )}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em] text-zinc-100">
                  SOC War Room
                </h2>
                <span className="rounded-full border border-[var(--border-input)] bg-[#16161c] px-2 py-px font-mono text-[0.6rem] font-medium text-zinc-400">
                  1-way SSE
                </span>
              </div>
              <p
                className={cn(
                  'mt-0.5 truncate text-[0.6875rem] leading-tight',
                  activeWorkingAgents.length > 0
                    ? 'font-medium text-sky-400'
                    : isReconnecting
                      ? 'text-amber-400'
                      : 'text-zinc-400',
                )}
              >
                {headerSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => {
                  if (v) setSearchQuery('');
                  return !v;
                });
              }}
              aria-label="Search War Room messages"
              className={cn(
                'grid h-7 w-7 place-items-center rounded-full transition-colors active:scale-95',
                searchOpen
                  ? 'bg-sky-400/15 text-sky-300'
                  : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100',
              )}
            >
              <Search className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse SOC War Room Chat"
              className="grid h-7 w-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-[#1e1e26] hover:text-zinc-100 active:scale-95"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Pinned Incident Filter & Search Sub-bar */}
        <div className="shrink-0 space-y-1.5 border-b border-dashed border-[var(--border-subtle-strong)] bg-[rgba(17,17,21,0.94)] px-3.5 py-2 text-[0.6875rem]">
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Filter War Room by incident"
              value={incidentFilter}
              onChange={(e) => setIncidentFilter(e.target.value)}
              className="af-capsule-select h-7 min-w-0 flex-1 px-3 text-[0.6875rem] text-zinc-200"
            >
              <option value="all">
                All tracked incidents ({trackedIncidents.length})
              </option>
              {trackedIncidents.map((inc) => (
                <option key={inc.incidentId ?? ''} value={inc.incidentId ?? ''}>
                  {inc.incidentTitle ?? inc.incidentId}
                </option>
              ))}
            </select>

            {roleFilter && (
              <button
                type="button"
                onClick={onClearRoleFilter}
                className="inline-flex max-w-[10.5rem] shrink-0 items-center gap-1 rounded-full border border-sky-400/35 bg-sky-400/12 px-2.5 py-0.5 text-[0.65rem] font-medium text-sky-300 transition-colors hover:bg-sky-400/20 active:scale-95"
              >
                <span className="truncate">@{roleFilter}</span>
                <X className="h-2.5 w-2.5 shrink-0" />
              </button>
            )}
          </div>

          {searchOpen && (
            <div className="disclosure-enter relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3 w-3 text-zinc-400" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter messages, CVE, target…"
                aria-label="Filter War Room text"
                className="af-capsule-input h-7 w-full pr-7 pl-7 text-[0.6875rem]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 text-zinc-400 hover:text-zinc-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Obsidian Zinc Wallpaper Message Stream */}
        <div className="war-room-chat-wallpaper relative min-h-0 flex-1">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="h-full overflow-y-auto px-2.5 pt-2.5 pb-3"
          >
            {sections.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                <span className="rounded-full border border-[var(--border-subtle-strong)] bg-[#16161c]/95 px-3 py-1 text-[0.72rem] font-medium text-zinc-300 shadow-sm">
                  No messages yet
                </span>
                <p className="mt-2 max-w-[16rem] text-[0.6875rem] leading-relaxed text-zinc-400">
                  {searchQuery || roleFilter || incidentFilter !== 'all'
                    ? 'No War Room events match the current filter.'
                    : 'Live agent handoffs, exploit checks, and Trust Gate verdicts stream here automatically.'}
                </p>
              </div>
            ) : (
              sections.map((section, sectionIdx) => (
                <div key={section.dayKey} className="mb-2">
                  {/* Inline Date Pill */}
                  <div className="my-2 flex justify-center">
                    <span className="rounded-full border border-[var(--border-subtle-strong)] bg-[#16161c]/95 px-2.5 py-0.5 text-[0.65rem] font-medium text-zinc-300 shadow-sm">
                      {section.dayLabel}
                    </span>
                  </div>

                  {section.items.map((item, itemIdx) => {
                    const { message: msg, isFirstInRun, isLastInRun, showIncidentQuote } = item;
                    const isVeryLastMessage =
                      sectionIdx === sections.length - 1 &&
                      itemIdx === section.items.length - 1;
                    const typingFollowsSameSender =
                      isVeryLastMessage &&
                      activeWorkingAgents.length > 0 &&
                      activeWorkingAgents[0]?.roleTitle === msg.roleTitle;
                    const showAvatarAndTail = isLastInRun && !typingFollowsSameSender;
                    const worker = workerByRole.get(msg.roleTitle);
                    const nameColor = ROLE_NAME_COLOR[msg.roleTitle] ?? '#38bdf8';
                    const initials =
                      worker?.initials ??
                      ROLE_FALLBACK_INITIALS[msg.roleTitle] ??
                      msg.roleTitle.slice(0, 2).toUpperCase();
                    const quoteAccent = TONE_QUOTE_ACCENT[msg.tone];
                    const staggerMs = Math.min(runningAnimIdx * 22, 132);
                    runningAnimIdx += 1;

                    // Asymmetric speech bubble border-radius stack
                    const bubbleRadius =
                      isFirstInRun && showAvatarAndTail
                        ? 'rounded-[16px] rounded-bl-[4px]'
                        : isFirstInRun
                          ? 'rounded-[16px] rounded-bl-[5px]'
                          : showAvatarAndTail
                            ? 'rounded-[16px] rounded-tl-[5px] rounded-bl-[4px]'
                            : 'rounded-[16px] rounded-tl-[5px] rounded-bl-[5px]';

                    return (
                      <div
                        key={msg.id}
                        style={{ '--stagger-ms': `${staggerMs}ms` } as CSSProperties}
                        className={cn(
                          'war-room-bubble-enter flex items-end gap-2',
                          isFirstInRun ? 'mt-2.5 first:mt-1' : 'mt-[3px]',
                        )}
                      >
                        {/* Left Avatar Column (28px, anchored only on last bubble of run) */}
                        <div className="w-7 shrink-0 self-end">
                          {showAvatarAndTail && (
                            <button
                              type="button"
                              onClick={() => handleToggleRole(msg.roleTitle)}
                              title={`Filter by ${msg.roleTitle}`}
                              className="group relative block h-7 w-7 overflow-hidden rounded-full bg-[#1c1c24] ring-1 ring-[#2c2c35] transition-transform duration-150 hover:scale-105 active:scale-95"
                            >
                              {worker?.avatarUrl ? (
                                <img
                                  src={worker.avatarUrl}
                                  alt={msg.roleTitle}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span
                                  className="grid h-full w-full place-items-center text-[0.625rem] font-bold"
                                  style={{ color: nameColor }}
                                >
                                  {initials}
                                </span>
                              )}
                            </button>
                          )}
                        </div>

                        {/* Obsidian Speech Bubble */}
                        <div
                          className={cn(
                            'relative max-w-[calc(100%-2.5rem)] min-w-[9.5rem] border border-[#25252d] bg-[#16161c]/95 px-2.5 py-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.35)]',
                            bubbleRadius,
                          )}
                        >
                          {/* Subtle SVG speech tail on the final bubble of a consecutive run */}
                          {showAvatarAndTail && (
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 8 11"
                              className="pointer-events-none absolute -left-[6px] bottom-0 h-[11px] w-[8px] text-[#16161c]"
                            >
                              <path
                                d="M8 0v11H0C3.2 10.2 6.2 7.2 8 0Z"
                                fill="currentColor"
                              />
                            </svg>
                          )}

                          {/* Colored Sender Name (first bubble of run only) */}
                          {isFirstInRun && (
                            <div className="mb-0.5 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleRole(msg.roleTitle)}
                                className="truncate text-left text-[0.72rem] leading-snug font-semibold hover:underline"
                                style={{ color: nameColor }}
                              >
                                {msg.roleTitle}
                              </button>
                            </div>
                          )}

                          {/* Reply-Style Incident Context Quote */}
                          {showIncidentQuote && (
                            <button
                              type="button"
                              onClick={() => onOpenIncident(msg.incidentId)}
                              className="war-room-quote-btn relative mb-1 flex w-full items-center justify-between gap-2 overflow-hidden rounded-[10px] border border-[#24242c] bg-[#1c1c23]/90 py-1 pr-2 pl-3 text-left transition-colors hover:border-[#32323d] hover:bg-[#22222b] active:scale-[0.99]"
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'absolute inset-y-1 left-0 w-[2.5px] rounded-full',
                                  quoteAccent.bar,
                                )}
                              />
                              <span className="min-w-0 flex-1">
                                <span
                                  className={cn(
                                    'block truncate text-[0.65rem] leading-tight font-semibold',
                                    quoteAccent.title,
                                  )}
                                >
                                  {msg.incidentTitle || shortIncidentRef(msg.incidentId)}
                                </span>
                                <span className="block truncate font-mono text-[0.6rem] leading-tight text-zinc-400">
                                  {shortIncidentRef(msg.incidentId)}
                                  {msg.modelId ? ` · ${msg.modelId}` : ''}
                                  {msg.tokens ? ` · ${msg.tokens.toLocaleString()} tok` : ''}
                                </span>
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.625rem] font-medium text-zinc-300">
                                Inspect
                                <ArrowUpRight className="war-room-quote-arrow h-3 w-3 transition-transform duration-150" />
                              </span>
                            </button>
                          )}

                          {/* Message Copy + Inline Floated Timestamp & Checkmarks */}
                          <div className="flow-root text-[0.76rem] leading-[1.42] break-words text-zinc-100">
                            <span>{msg.text}</span>
                            <span className="float-right mt-1 ml-2.5 inline-flex items-center gap-0.5 text-[0.625rem] leading-none text-zinc-400/90 tabular-nums select-none">
                              <span>{formatBubbleTime(msg.timestamp)}</span>
                              <CheckCheck
                                aria-hidden="true"
                                className={cn('h-3 w-3 shrink-0', quoteAccent.tick)}
                              />
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )}

            {/* Live Typing / Analyzing Bubble when an agent is working */}
            {activeWorkingAgents.length > 0 && (
              <div
                className={cn(
                  'war-room-bubble-enter flex items-end gap-2',
                  visibleMessages[visibleMessages.length - 1]?.roleTitle ===
                    activeWorkingAgents[0]!.roleTitle
                    ? 'mt-[3px]'
                    : 'mt-2.5',
                )}
              >
                <div className="w-7 shrink-0">
                  {(() => {
                    const lead = activeWorkingAgents[0]!;
                    const w = workerByRole.get(lead.roleTitle);
                    return (
                      <span className="block h-7 w-7 overflow-hidden rounded-full bg-[#1c1c24] ring-1 ring-sky-400/40">
                        {w?.avatarUrl ? (
                          <img
                            src={w.avatarUrl}
                            alt={lead.roleTitle}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="grid h-full w-full place-items-center text-[0.6rem] font-bold text-sky-300">
                            {ROLE_FALLBACK_INITIALS[lead.roleTitle] ?? 'AI'}
                          </span>
                        )}
                      </span>
                    );
                  })()}
                </div>
                <div className="inline-flex items-center gap-2 rounded-[16px] rounded-bl-[4px] border border-[#25252d] bg-[#16161c]/95 px-3 py-2 text-[0.6875rem] text-zinc-300">
                  <span className="max-w-[13rem] truncate text-zinc-400">
                    {activeWorkingAgents[0]!.roleTitle}
                  </span>
                  <span className="inline-flex items-center gap-1" aria-label="Agent working">
                    <span
                      className="war-room-typing-dot h-1.5 w-1.5 rounded-full bg-sky-400"
                      style={{ animationDelay: '0ms' }}
                    />
                    <span
                      className="war-room-typing-dot h-1.5 w-1.5 rounded-full bg-sky-400"
                      style={{ animationDelay: '160ms' }}
                    />
                    <span
                      className="war-room-typing-dot h-1.5 w-1.5 rounded-full bg-sky-400"
                      style={{ animationDelay: '320ms' }}
                    />
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Floating Jump-to-Latest Button */}
          <button
            type="button"
            data-visible={!atBottom}
            aria-label="Scroll to latest messages"
            onClick={() => scrollToBottom('smooth')}
            className="war-room-fab absolute right-3 bottom-3 z-20 grid h-8 w-8 place-items-center rounded-full border border-[#2e2e38] bg-[#18181f]/95 text-zinc-200 shadow-lg backdrop-blur hover:border-zinc-500 hover:bg-[#22222b] active:scale-95"
          >
            <ArrowDown className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-2 -right-1 rounded-full bg-sky-400 px-1.5 py-px font-mono text-[0.6rem] font-bold text-zinc-950 tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>
        </div>

        {/* Honest Broadcast Channel Footer Bar */}
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-dashed border-[var(--border-subtle-strong)] bg-[rgba(17,17,21,0.94)] px-4 py-2.5 text-[0.6875rem] text-zinc-400">
          <span className="truncate">
            Broadcast channel · Redacted 1-way SSE ({visibleMessages.length})
          </span>
          {(roleFilter || incidentFilter !== 'all' || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setIncidentFilter('all');
                setSearchQuery('');
                onClearRoleFilter();
              }}
              className="shrink-0 rounded-full border border-[var(--border-input)] bg-[#16161c] px-2.5 py-0.5 text-[0.65rem] font-medium text-sky-400 transition-colors hover:border-sky-400/40 hover:text-sky-300"
            >
              Reset
            </button>
          )}
        </footer>
      </aside>
    </div>
  );
}
