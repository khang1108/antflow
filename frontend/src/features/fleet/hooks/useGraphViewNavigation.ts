import {
  type SecurityGraphLens
} from '@/shared/api/fleetGraphApi';
import { useAppStore } from '@/store/useAppStore';
import { useState } from 'react';

export function useGraphViewNavigation() {
  const graphNavIntent = useAppStore((s) => s.graphNavIntent);
  const clearGraphNavIntent = useAppStore((s) => s.clearGraphNavIntent);
  const setRoute = useAppStore((s) => s.setRoute);
  const isOrgAdmin = useAppStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );

  const [level, setLevel] = useState<'fleet' | 'service'>(() =>
    graphNavIntent?.level === 'service' && graphNavIntent.targetId ? 'service' : 'fleet',
  );
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(
    () => graphNavIntent?.targetId ?? null,
  );
  const [lens, setLens] = useState<SecurityGraphLens>(() => graphNavIntent?.lens ?? 'attack_surface');
  const [incidentOverlayId, setIncidentOverlayId] = useState<string | null>(
    () => graphNavIntent?.incidentId ?? null,
  );
  const [includeGuarded, setIncludeGuarded] = useState(true);

  return {
    setSelectedTargetId,
    graphNavIntent,
    clearGraphNavIntent,
    setRoute,
    isOrgAdmin,
    level,
    setLevel,
    selectedTargetId,
    lens,
    setLens,
    incidentOverlayId,
    setIncidentOverlayId,
    includeGuarded,
    setIncludeGuarded,
  };
}
