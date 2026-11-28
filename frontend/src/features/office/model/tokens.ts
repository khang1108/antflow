import type { StageRoomId, WorkerStatus, ZoneId } from './types';

export const OFFICE_TOKENS = {
  background: '#09090b',
  surface: '#2a2b36',
  deskSurface: '#56586a',
  primary: '#f4f4f5',
  accent: '#e4e4e7',
  warmLamp: '#fbbf24',
  deepBlue: '#111115',
  midBlue: '#383a48',
  border: '#525466',
  text: '#f4f4f5',
  muted: '#a1a1aa',
  success: '#34d399',
  warning: '#fbbf24',
  error: '#fb7185',
} as const;

export const OFFICE_STATUS_META: Record<
  WorkerStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  working: {
    label: 'Working',
    color: '#34d399',
    bg: '#10241e',
    border: '#059669',
  },
  idle: {
    label: 'Idle',
    color: '#d4d4d8',
    bg: '#18181f',
    border: '#3f3f46',
  },
  collaborating: {
    label: 'Collaborating',
    color: '#38bdf8',
    bg: '#0f212b',
    border: '#0284c7',
  },
  meeting: {
    label: 'Meeting',
    color: '#e4e4e7',
    bg: '#1e1e26',
    border: '#52525b',
  },
  waiting: {
    label: 'Waiting Approval',
    color: '#fbbf24',
    bg: '#261e0f',
    border: '#d97706',
  },
  completed: {
    label: 'Completed',
    color: '#6ee7b7',
    bg: '#0f241d',
    border: '#10b981',
  },
  error: {
    label: 'Error',
    color: '#fb7185',
    bg: '#291319',
    border: '#e11d48',
  },
  offline: {
    label: 'Offline',
    color: '#a1a1aa',
    bg: '#141419',
    border: '#27272e',
  },
  unknown: {
    label: 'Unknown',
    color: '#a1a1aa',
    bg: '#141419',
    border: '#3f3f46',
  },
};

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
  'lounge',
  'radar_tower',
  'briefing_room',
  'knowledge_lab',
  'shield_post',
  'coding_bay',
  'docker_station',
  'duel_arena',
  'approval_hub',
];

export const STAGE_ROOM_META: Readonly<Record<StageRoomId, StageRoomMeta>> = {
  lounge: {
    id: 'lounge',
    shortLabel: 'Lounge',
    label: 'Lounge & Recreation',
    subtitle: 'Idle & standby social hub',
    accentColor: '#fbbf24',
    floorTint: '#2b2824',
    borderTint: '#fbbf24',
  },
  radar_tower: {
    id: 'radar_tower',
    badgeNumber: 1,
    shortLabel: '1. Radar',
    label: 'Threat Radar Tower',
    subtitle: '24/7 Watchdog & anomaly detection',
    accentColor: '#38bdf8',
    floorTint: '#222833',
    borderTint: '#38bdf8',
  },
  briefing_room: {
    id: 'briefing_room',
    badgeNumber: 2,
    shortLabel: '2. Briefing',
    label: 'Briefing & Triage Room',
    subtitle: 'Bug intake, exposure & task assignment',
    accentColor: '#e4e4e7',
    floorTint: '#262934',
    borderTint: '#a1a1aa',
  },
  knowledge_lab: {
    id: 'knowledge_lab',
    badgeNumber: 3,
    shortLabel: '3. Graph Lab',
    label: 'Knowledge Graph Lab',
    subtitle: 'CPG reachability & fleet topology',
    accentColor: '#2dd4bf',
    floorTint: '#202d2d',
    borderTint: '#2dd4bf',
  },
  shield_post: {
    id: 'shield_post',
    badgeNumber: 4,
    shortLabel: '4. Shield',
    label: 'Shield Gateway Post',
    subtitle: 'WAF rules & historical traffic hunt',
    accentColor: '#fbbf24',
    floorTint: '#2d2821',
    borderTint: '#fbbf24',
  },
  coding_bay: {
    id: 'coding_bay',
    badgeNumber: 5,
    shortLabel: '5. Coding',
    label: 'Engineering Coding Bay',
    subtitle: 'Worktree patches & exploit scripting',
    accentColor: '#34d399',
    floorTint: '#212c29',
    borderTint: '#34d399',
  },
  docker_station: {
    id: 'docker_station',
    badgeNumber: 6,
    shortLabel: '6. Docker',
    label: 'Docker & Server Station',
    subtitle: 'Isolated sandbox & staging canary',
    accentColor: '#38bdf8',
    floorTint: '#212732',
    borderTint: '#38bdf8',
  },
  duel_arena: {
    id: 'duel_arena',
    badgeNumber: 7,
    shortLabel: '7. Arena',
    label: 'Red vs Blue Arena',
    subtitle: 'Adversarial duel & Arbiter dais',
    accentColor: '#fb7185',
    floorTint: '#28222a',
    borderTint: '#fb7185',
  },
  approval_hub: {
    id: 'approval_hub',
    badgeNumber: 8,
    shortLabel: '8. Approval',
    label: 'Approval & Release Hub',
    subtitle: 'Human sign-off & Draft PR launch',
    accentColor: '#34d399',
    floorTint: '#1f2e29',
    borderTint: '#34d399',
  },
};

export const ZONE_LABELS: Record<ZoneId, string> = {
  lounge: STAGE_ROOM_META.lounge.label,
  radar_tower: STAGE_ROOM_META.radar_tower.label,
  briefing_room: STAGE_ROOM_META.briefing_room.label,
  knowledge_lab: STAGE_ROOM_META.knowledge_lab.label,
  shield_post: STAGE_ROOM_META.shield_post.label,
  coding_bay: STAGE_ROOM_META.coding_bay.label,
  docker_station: STAGE_ROOM_META.docker_station.label,
  duel_arena: STAGE_ROOM_META.duel_arena.label,
  approval_hub: STAGE_ROOM_META.approval_hub.label,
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
  'Threat Intel Analyst': '#38bdf8',
  'Triage & Hunt Analyst': '#fbbf24',
  'Recon & Threat Modeler': '#2dd4bf',
  'Red Team Operator': '#fb7185',
  'Blue Team Engineer': '#34d399',
  'Containment Officer': '#fbbf24',
  'Security Gatekeeper': '#38bdf8',
  Arbiter: '#e4e4e7',
};

export type CharacterHairStyle =
  | 'spiky'
  | 'bob'
  | 'beanie'
  | 'ponytail'
  | 'crop'
  | 'bun'
  | 'swept'
  | 'layered'
  | 'cap'
  | 'sidepart';

export type CharacterAccessory =
  | 'visor'
  | 'headset'
  | 'glasses'
  | 'tablet'
  | 'badge'
  | 'round_glasses'
  | 'headphones'
  | 'scarf'
  | 'cap_badge'
  | 'pin';

export interface CharacterVisualPreset {
  characterId: string;
  outfitColor: string;
  pantsColor: string;
  hairColor: string;
  skinColor: string;
  accentColor: string;
  hairStyle: CharacterHairStyle;
  accessory: CharacterAccessory;
  glbUrl?: string;
}

export const CHARACTER_VISUAL_PRESETS: readonly CharacterVisualPreset[] = [
  {
    characterId: 'office-char-01',
    outfitColor: '#9ca3af',
    pantsColor: '#27272a',
    hairColor: '#18181b',
    skinColor: '#e2b38c',
    accentColor: '#38bdf8',
    hairStyle: 'spiky',
    accessory: 'visor',
  },
  {
    characterId: 'office-char-02',
    outfitColor: '#a8a29e',
    pantsColor: '#1f1f26',
    hairColor: '#5B3A29',
    skinColor: '#deae86',
    accentColor: '#fbbf24',
    hairStyle: 'bob',
    accessory: 'headset',
  },
  {
    characterId: 'office-char-03',
    outfitColor: '#94a3b8',
    pantsColor: '#27272a',
    hairColor: '#2C221E',
    skinColor: '#e6b896',
    accentColor: '#2dd4bf',
    hairStyle: 'beanie',
    accessory: 'glasses',
  },
  {
    characterId: 'office-char-04',
    outfitColor: '#b0b4c0',
    pantsColor: '#1f1f26',
    hairColor: '#9A4627',
    skinColor: '#e3b590',
    accentColor: '#e4e4e7',
    hairStyle: 'ponytail',
    accessory: 'tablet',
  },
  {
    characterId: 'office-char-05',
    outfitColor: '#a1a1aa',
    pantsColor: '#27272a',
    hairColor: '#C58C45',
    skinColor: '#dba77e',
    accentColor: '#38bdf8',
    hairStyle: 'crop',
    accessory: 'badge',
  },
  {
    characterId: 'office-char-06',
    outfitColor: '#b8b5b0',
    pantsColor: '#1f1f26',
    hairColor: '#18181b',
    skinColor: '#e1b08a',
    accentColor: '#fb7185',
    hairStyle: 'bun',
    accessory: 'round_glasses',
  },
  {
    characterId: 'office-char-07',
    outfitColor: '#9aa1b2',
    pantsColor: '#27272a',
    hairColor: '#4A5568',
    skinColor: '#cf966d',
    accentColor: '#34d399',
    hairStyle: 'swept',
    accessory: 'headphones',
  },
  {
    characterId: 'office-char-08',
    outfitColor: '#a6a9b6',
    pantsColor: '#1f1f26',
    hairColor: '#3D2B1F',
    skinColor: '#e4b792',
    accentColor: '#fbbf24',
    hairStyle: 'layered',
    accessory: 'scarf',
  },
  {
    characterId: 'office-char-09',
    outfitColor: '#9ea3b0',
    pantsColor: '#27272a',
    hairColor: '#222222',
    skinColor: '#c48957',
    accentColor: '#e4e4e7',
    hairStyle: 'cap',
    accessory: 'cap_badge',
  },
  {
    characterId: 'office-char-10',
    outfitColor: '#aba8a4',
    pantsColor: '#1f1f26',
    hairColor: '#6B4226',
    skinColor: '#e0b18c',
    accentColor: '#34d399',
    hairStyle: 'sidepart',
    accessory: 'pin',
  },
];
