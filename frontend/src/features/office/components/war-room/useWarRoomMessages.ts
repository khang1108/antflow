import { useMemo } from 'react';
import { groupWarRoomMessages } from '../../state/warRoomChat';
import type { OfficeWorker } from '../../model/types';
import type { WarRoomChatPanelProps } from './types';

export function useWarRoomMessages(
  { workers, activityByRole, messages, roleFilter }: Required<Pick<WarRoomChatPanelProps, 'workers' | 'activityByRole' | 'messages' | 'roleFilter'>>,
  incidentFilter: string, searchQuery: string,
) {
  const workerByRole = useMemo(() => {
    const map = new Map<string, OfficeWorker>();
    for (const w of workers) {
      if (!map.has(w.role)) map.set(w.role, w);
    }
    return map;
  }, [workers]);

  const activeWorkingAgents = useMemo(() => {
    const list: Array<{ roleTitle: string; label: string; }> = [];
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

  return { workerByRole, activeWorkingAgents, visibleMessages, sections };
}
