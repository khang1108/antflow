import type { ConduitTone } from '../../state/departmentRoster';

export function toneToColorHex(tone: ConduitTone, fallback: string): string {
  switch (tone) {
    case 'rose':
      return '#fb7185';
    case 'amber':
      return '#fbbf24';
    case 'emerald':
      return '#34d399';
    case 'sky':
      return '#38bdf8';
    case 'idle':
    default:
      return fallback;
  }
}
