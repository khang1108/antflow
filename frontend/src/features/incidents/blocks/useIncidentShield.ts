import { useCallback, useEffect, useState } from 'react';
import type { ContainmentAction, DetectionRule, IncidentMetrics, Rollout } from '@contracts/index';
import { shieldApi } from '@/shared/api/shieldApi';

export interface IncidentShieldState {
  incidentId: string;
  actions: ContainmentAction[];
  detectionRules: DetectionRule[];
  rollouts: Rollout[];
  metrics: IncidentMetrics | null;
  error: string | null;
}

const ACTIVE_ROLLOUT = new Set(['pending', 'starting', 'canary']);
const FAST_POLL_MS = 2000;
const SLOW_POLL_MS = 6000;

/**
 * Polls containment, rollouts and metrics for one incident: every 2s while a staging canary runs
 * (so the step table moves), otherwise every 6s. `refreshKey` forces an immediate reload (SSE).
 */
export function useIncidentShield(incidentId: string | null, refreshKey: number) {
  const [state, setState] = useState<IncidentShieldState | null>(null);

  const load = useCallback(async (id: string) => {
    const [containment, rollouts, metrics] = await Promise.allSettled([
      shieldApi.getContainment(id),
      shieldApi.listRollouts(id),
      shieldApi.getMetrics(id),
    ]);
    const firstError = [containment, rollouts, metrics].find((r) => r.status === 'rejected');
    setState({
      incidentId: id,
      actions: containment.status === 'fulfilled' ? containment.value.actions : [],
      detectionRules: containment.status === 'fulfilled' ? containment.value.detectionRules : [],
      rollouts: rollouts.status === 'fulfilled' ? rollouts.value : [],
      metrics: metrics.status === 'fulfilled' ? metrics.value : null,
      error: firstError && firstError.status === 'rejected'
        ? (firstError.reason instanceof Error ? firstError.reason.message : 'Unable to load shield state')
        : null,
    });
  }, []);

  const visible = state && state.incidentId === incidentId ? state : null;
  const fast = visible?.rollouts.some((r) => ACTIVE_ROLLOUT.has(r.status)) ?? false;

  useEffect(() => {
    if (!incidentId) return;
    let cancelled = false;
    const tick = () => { if (!cancelled) void load(incidentId).catch(() => undefined); };
    tick();
    const timer = window.setInterval(tick, fast ? FAST_POLL_MS : SLOW_POLL_MS);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [incidentId, refreshKey, fast, load]);

  return { shield: visible, reload: () => (incidentId ? load(incidentId) : Promise.resolve()) };
}
