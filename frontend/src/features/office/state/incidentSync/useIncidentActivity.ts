import type { IncidentOfficeSyncResult, SandboxPreparingDetail } from './types';
import {
  useState,
  useRef,
  useEffect,
  useMemo,
} from 'react';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { IncidentActivityMeta } from '../incidentActivity';
import type { AuditRunDto, RuntimeStatusDto } from '@/shared/api/securityApi';
import type { ConnectionState } from '../../model/types';
import { startIncidentTracking } from './tracking';
import { deriveOfficeSync } from './officeSync';

export const SANDBOX_PREPARING_EVENT = 'antflow:sandbox-preparing';

/**
 * Follows the org's live incidents, running code audits, Dual-Radar Watchdog ticks, and
 * container sandbox builds so active AI agents move naturally across the 4 team rooms.
 */
export function useIncidentActivity(enabled: boolean): IncidentOfficeSyncResult {
  const [eventsByIncident, setEventsByIncident] = useState<Record<string, IncidentStreamEvent[]>>({});
  const [metaByIncident, setMetaByIncident] = useState<Record<string, IncidentActivityMeta>>({});
  const [runningAudits, setRunningAudits] = useState<AuditRunDto[]>([]);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusDto | null>(null);
  const [preparingTargets, setPreparingTargets] = useState<Record<string, boolean>>({});
  const [connectionState, setConnectionState] = useState<ConnectionState>('live');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const streamsRef = useRef(new Map<string, () => void>());

  useEffect(() => {
    if (!enabled) return;
    const handlePreparing = (event: Event) => {
      const detail = (event as CustomEvent<SandboxPreparingDetail>).detail;
      if (!detail?.targetId) return;
      setPreparingTargets((prev) => {
        if (detail.active) {
          return { ...prev, [detail.targetId]: true };
        }
        const next = { ...prev };
        delete next[detail.targetId];
        return next;
      });
    };
    window.addEventListener(SANDBOX_PREPARING_EVENT, handlePreparing);
    return () => window.removeEventListener(SANDBOX_PREPARING_EVENT, handlePreparing);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    return startIncidentTracking(
      streamsRef.current, setConnectionState, setEventsByIncident, setMetaByIncident,
      setRunningAudits, setRuntimeStatus, setNowMs,
    );
  }, [enabled]);

  return useMemo(() => {
    return deriveOfficeSync(
      eventsByIncident, metaByIncident, runningAudits, runtimeStatus,
      preparingTargets, connectionState, nowMs,
    );
  }, [
    connectionState,
    eventsByIncident,
    metaByIncident,
    nowMs,
    preparingTargets,
    runningAudits,
    runtimeStatus,
  ]);
}
