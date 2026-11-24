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

/** Fixed avatar per response-team role; a worker keeps its own avatar when one is set locally. */
const ROLE_AVATAR_IDS: Readonly<Record<string, string>> = {
  'Software Engineer': 'chibi-01',
  'Recon & Threat Modeler': 'chibi-02',
  'Red Team Operator': 'chibi-03',
  'Blue Team Engineer': 'chibi-04',
  'Security Gatekeeper': 'chibi-05',
  'Threat Intel Analyst': 'chibi-06',
  'Containment Officer': 'chibi-07',
  'Triage & Hunt Analyst': 'chibi-08',
  Arbiter: 'chibi-09',
};

export function avatarSrcForRole(roleTitle: string): string | undefined {
  const avatarId = ROLE_AVATAR_IDS[roleTitle];
  return CHIBI_AVATARS.find((option) => option.id === avatarId)?.src;
}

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
