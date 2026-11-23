import type { WorkerAccentColor } from '@domain/index';
import logoUrl from '../../assets/Logo.png';

export interface WorkerAvatarOption {
  id: string;
  label: string;
  src?: string;
  accentColor: WorkerAccentColor;
}

const chibiModules = import.meta.glob<string>('../../assets/avatars/chibi-*.png', {
  eager: true,
  import: 'default',
});

const ACCENT_CYCLE: readonly WorkerAccentColor[] = ['purple', 'teal', 'blue', 'pink'];

const CHIBI_AVATARS: WorkerAvatarOption[] = Object.entries(chibiModules)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, url], index) => {
    const match = /chibi-(\d+)\.png$/.exec(path);
    const num = match?.[1] ?? String(index + 1).padStart(2, '0');
    return {
      id: `chibi-${num}`,
      label: `Chibi #${num}`,
      src: url,
      accentColor: ACCENT_CYCLE[index % ACCENT_CYCLE.length] ?? 'purple',
    };
  });

export const WORKER_AVATAR_OPTIONS: WorkerAvatarOption[] = [
  ...CHIBI_AVATARS,
  {
    id: 'antflow-mascot',
    label: 'AntFlow Mascot',
    src: logoUrl,
    accentColor: 'teal',
  },
  {
    id: 'initials',
    label: 'Initials Badge',
    accentColor: 'purple',
  },
];
