import type { StageRoomId, ZoneId } from '../types';

export interface StageRoomMeta {
  id: StageRoomId;
  badgeNumber?: number;
  shortLabel: string;
  label: string;
  subtitle: string;
  accentColor: string;
  floorTint: string;
  borderTint: string;
}

export const STAGE_ROOM_ORDER: readonly StageRoomId[] = [
  'red',
  'blue',
  'arbiter',
  'intel',
];

export const STAGE_ROOM_META: Readonly<Record<StageRoomId, StageRoomMeta>> = {
  red: {
    id: 'red',
    badgeNumber: 1,
    shortLabel: 'Red Team',
    label: 'Red Team Lab',
    subtitle: 'Campaign reconnaissance, probing & patch breaking',
    accentColor: '#fb7185',
    floorTint: '#291e24',
    borderTint: '#fb7185',
  },
  blue: {
    id: 'blue',
    badgeNumber: 2,
    shortLabel: 'Blue Team',
    label: 'Blue Team Bay',
    subtitle: 'Root-cause analysis, patching & containment review',
    accentColor: '#34d399',
    floorTint: '#202b27',
    borderTint: '#34d399',
  },
  arbiter: {
    id: 'arbiter',
    badgeNumber: 3,
    shortLabel: 'Arbiter',
    label: 'Arbiter Chamber',
    subtitle: 'Independent exploit confirmation & gatekeeper verdict',
    accentColor: '#2dd4bf',
    floorTint: '#202d2d',
    borderTint: '#2dd4bf',
  },
  intel: {
    id: 'intel',
    badgeNumber: 4,
    shortLabel: 'Threat Intel',
    label: 'Threat Intel Tower',
    subtitle: 'Advisory triage, threat intel digest & anomaly hunts',
    accentColor: '#38bdf8',
    floorTint: '#222833',
    borderTint: '#38bdf8',
  },
};

export const ZONE_LABELS: Record<ZoneId, string> = {
  red: STAGE_ROOM_META.red.label,
  blue: STAGE_ROOM_META.blue.label,
  arbiter: STAGE_ROOM_META.arbiter.label,
  intel: STAGE_ROOM_META.intel.label,
  workstations_a: 'Workstations A',
  workstations_b: 'Workstations B',
  meeting_room: 'Meeting Room',
  collab_hub: 'Collaboration Hub',
  review_corner: 'Review Corner',
  coffee_corner: 'Coffee Corner',
  entrance_corridor: 'Corridor',
  service_pod: 'Service Execution Pod',
};

export const ROLE_ACCENT_COLOR: Readonly<Record<string, string>> = {
  red: '#fb7185',
  blue: '#34d399',
  arbiter: '#2dd4bf',
  intel: '#38bdf8',
  'Red Team': '#fb7185',
  'Blue Team': '#34d399',
  Arbiter: '#2dd4bf',
  'Threat Intel': '#38bdf8',
  'threat-intel-digest': '#38bdf8',
  'anomaly-triage': '#38bdf8',
  'surface-mapper': '#fb7185',
  'containment-reviewer': '#34d399',
  'gatekeeper-reviewer': '#2dd4bf',
};
