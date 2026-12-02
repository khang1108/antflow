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
