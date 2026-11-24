import type { WorkerStatus, ZoneId } from './types';

export const OFFICE_PIXEL_SIZE = 2;

export const OFFICE_TOKENS = {
  background: '#0A101E',
  surface: '#1D2B44',
  deskSurface: '#2B3B57',
  primary: '#3B82F6',
  accent: '#60A5FA',
  warmLamp: '#F4BE69',
  deepBlue: '#0E1729',
  midBlue: '#263856',
  border: '#2B3E5E',
  text: '#EDF3FF',
  muted: '#8898B3',
  success: '#34D399',
  warning: '#F4BE69',
  error: '#F87171',
} as const;

export const OFFICE_STATUS_META: Record<
  WorkerStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  working: {
    label: 'Working',
    color: '#93C5FD',
    bg: '#172E59',
    border: '#3B82F6',
  },
  idle: {
    label: 'Idle',
    color: '#CBD5E1',
    bg: '#1B273D',
    border: '#3B4F73',
  },
  collaborating: {
    label: 'Collaborating',
    color: '#7DD3FC',
    bg: '#12314B',
    border: '#38BDF8',
  },
  meeting: {
    label: 'Meeting',
    color: '#A5B4FC',
    bg: '#1E2554',
    border: '#6366F1',
  },
  waiting: {
    label: 'Waiting Approval',
    color: '#FDE68A',
    bg: '#3B2B14',
    border: '#D97706',
  },
  completed: {
    label: 'Completed',
    color: '#6EE7B7',
    bg: '#0E3126',
    border: '#10B981',
  },
  error: {
    label: 'Error',
    color: '#FCA5A5',
    bg: '#3F171F',
    border: '#EF4444',
  },
  offline: {
    label: 'Offline',
    color: '#94A3B8',
    bg: '#151E2E',
    border: '#334155',
  },
  unknown: {
    label: 'Unknown',
    color: '#94A3B8',
    bg: '#162033',
    border: '#475569',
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
    outfitColor: '#356AC3',
    pantsColor: '#1E3A5F',
    hairColor: '#1B2432',
    skinColor: '#F3C6A5',
    accentColor: '#6DAAE4',
    hairStyle: 'spiky',
    accessory: 'visor',
  },
  {
    characterId: 'office-char-02',
    outfitColor: '#274A78',
    pantsColor: '#334155',
    hairColor: '#5B3A29',
    skinColor: '#EAC096',
    accentColor: '#93B5D9',
    hairStyle: 'bob',
    accessory: 'headset',
  },
  {
    characterId: 'office-char-03',
    outfitColor: '#2E9365',
    pantsColor: '#1E293B',
    hairColor: '#2C221E',
    skinColor: '#F7D3B5',
    accentColor: '#A7F3D0',
    hairStyle: 'beanie',
    accessory: 'glasses',
  },
  {
    characterId: 'office-char-04',
    outfitColor: '#4F7FD6',
    pantsColor: '#274A78',
    hairColor: '#9A4627',
    skinColor: '#F5CBA7',
    accentColor: '#EAF1FA',
    hairStyle: 'ponytail',
    accessory: 'tablet',
  },
  {
    characterId: 'office-char-05',
    outfitColor: '#3B6496',
    pantsColor: '#16283E',
    hairColor: '#C58C45',
    skinColor: '#E5B28A',
    accentColor: '#B98525',
    hairStyle: 'crop',
    accessory: 'badge',
  },
  {
    characterId: 'office-char-06',
    outfitColor: '#2C7A7B',
    pantsColor: '#1F364D',
    hairColor: '#16283E',
    skinColor: '#F1C29B',
    accentColor: '#6DAAE4',
    hairStyle: 'bun',
    accessory: 'round_glasses',
  },
  {
    characterId: 'office-char-07',
    outfitColor: '#1E3F6B',
    pantsColor: '#0F172A',
    hairColor: '#4A5568',
    skinColor: '#D69E76',
    accentColor: '#CB4F53',
    hairStyle: 'swept',
    accessory: 'headphones',
  },
  {
    characterId: 'office-char-08',
    outfitColor: '#5B8FD9',
    pantsColor: '#274A78',
    hairColor: '#3D2B1F',
    skinColor: '#F6CFAF',
    accentColor: '#F8FAFC',
    hairStyle: 'layered',
    accessory: 'scarf',
  },
  {
    characterId: 'office-char-09',
    outfitColor: '#456B99',
    pantsColor: '#1E293B',
    hairColor: '#222222',
    skinColor: '#C68B59',
    accentColor: '#6DAAE4',
    hairStyle: 'cap',
    accessory: 'cap_badge',
  },
  {
    characterId: 'office-char-10',
    outfitColor: '#2A5CAA',
    pantsColor: '#16283E',
    hairColor: '#6B4226',
    skinColor: '#EFC39E',
    accentColor: '#F4BE69',
    hairStyle: 'sidepart',
    accessory: 'pin',
  },
];
