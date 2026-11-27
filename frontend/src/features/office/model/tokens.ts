import type { WorkerStatus, ZoneId } from './types';

export const OFFICE_PIXEL_SIZE = 2;

export const OFFICE_TOKENS = {
  background: '#09090b',
  surface: '#141419',
  deskSurface: '#22222a',
  primary: '#f4f4f5',
  accent: '#e4e4e7',
  warmLamp: '#fbbf24',
  deepBlue: '#111115',
  midBlue: '#1c1c24',
  border: '#27272e',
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

export const ZONE_LABELS: Record<ZoneId, string> = {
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
    outfitColor: '#e4e4e7',
    pantsColor: '#27272a',
    hairColor: '#18181b',
    skinColor: '#F3C6A5',
    accentColor: '#38bdf8',
    hairStyle: 'spiky',
    accessory: 'visor',
  },
  {
    characterId: 'office-char-02',
    outfitColor: '#d4d4d8',
    pantsColor: '#1f1f26',
    hairColor: '#5B3A29',
    skinColor: '#EAC096',
    accentColor: '#fbbf24',
    hairStyle: 'bob',
    accessory: 'headset',
  },
  {
    characterId: 'office-char-03',
    outfitColor: '#e7e5e4',
    pantsColor: '#27272a',
    hairColor: '#2C221E',
    skinColor: '#F7D3B5',
    accentColor: '#2dd4bf',
    hairStyle: 'beanie',
    accessory: 'glasses',
  },
  {
    characterId: 'office-char-04',
    outfitColor: '#f4f4f5',
    pantsColor: '#1f1f26',
    hairColor: '#9A4627',
    skinColor: '#F5CBA7',
    accentColor: '#e4e4e7',
    hairStyle: 'ponytail',
    accessory: 'tablet',
  },
  {
    characterId: 'office-char-05',
    outfitColor: '#cbd5e1',
    pantsColor: '#27272a',
    hairColor: '#C58C45',
    skinColor: '#E5B28A',
    accentColor: '#38bdf8',
    hairStyle: 'crop',
    accessory: 'badge',
  },
  {
    characterId: 'office-char-06',
    outfitColor: '#f4f4f5',
    pantsColor: '#1f1f26',
    hairColor: '#18181b',
    skinColor: '#F1C29B',
    accentColor: '#fb7185',
    hairStyle: 'bun',
    accessory: 'round_glasses',
  },
  {
    characterId: 'office-char-07',
    outfitColor: '#d6d3d1',
    pantsColor: '#27272a',
    hairColor: '#4A5568',
    skinColor: '#D69E76',
    accentColor: '#34d399',
    hairStyle: 'swept',
    accessory: 'headphones',
  },
  {
    characterId: 'office-char-08',
    outfitColor: '#e4e4e7',
    pantsColor: '#1f1f26',
    hairColor: '#3D2B1F',
    skinColor: '#F6CFAF',
    accentColor: '#fbbf24',
    hairStyle: 'layered',
    accessory: 'scarf',
  },
  {
    characterId: 'office-char-09',
    outfitColor: '#d4d4d8',
    pantsColor: '#27272a',
    hairColor: '#222222',
    skinColor: '#C68B59',
    accentColor: '#e4e4e7',
    hairStyle: 'cap',
    accessory: 'cap_badge',
  },
  {
    characterId: 'office-char-10',
    outfitColor: '#e7e5e4',
    pantsColor: '#1f1f26',
    hairColor: '#6B4226',
    skinColor: '#EFC39E',
    accentColor: '#34d399',
    hairStyle: 'sidepart',
    accessory: 'pin',
  },
];
