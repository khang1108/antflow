import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { CrossServiceLink } from '@/shared/api/fleetGraphApi';
import type { CampusPodSummary, ConduitTone } from '../../state/departmentRoster';
import {
  COLOR_ROSE,
  COLOR_AMBER,
  COLOR_EMERALD,
  COLOR_SKY,
  COLOR_GUNMETAL,
  COLOR_PLATINUM,
} from './dimensions';

export function resolveConduitToneColor(tone: ConduitTone | undefined): string {
  switch (tone) {
    case 'rose':
      return COLOR_ROSE;
    case 'amber':
      return COLOR_AMBER;
    case 'emerald':
      return COLOR_EMERALD;
    case 'sky':
      return COLOR_SKY;
    default:
      return COLOR_AMBER;
  }
}

export function resolveDepartmentStatusColor(
  dept: FleetDepartment,
  summary: CampusPodSummary | undefined,
): { color: string; active: boolean } {
  if (summary) {
    if (!summary.hasActiveConduit) {
      return { color: COLOR_GUNMETAL, active: false };
    }
    return {
      color: resolveConduitToneColor(summary.conduitTone),
      active: true,
    };
  }

  if (dept.status === 'negotiating') {
    return { color: COLOR_AMBER, active: true };
  }
  if (dept.status === 'active') {
    return { color: COLOR_EMERALD, active: true };
  }
  return { color: COLOR_GUNMETAL, active: false };
}

export function resolveProtocolColor(protocol: CrossServiceLink['protocol']): string {
  if (protocol === 'http') return COLOR_SKY;
  if (protocol === 'kafka') return COLOR_EMERALD;
  return COLOR_PLATINUM;
}

export function isDepartmentActive(dept: FleetDepartment): boolean {
  return dept.status === 'active' || dept.status === 'negotiating';
}
