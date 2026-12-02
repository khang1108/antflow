import type { ConduitTone } from '../../state/departmentRoster';

const RED_TEAM_ROLES: ReadonlySet<string> = new Set(['Red Team']);
export const isRedTeam = (role: string): boolean => RED_TEAM_ROLES.has(role);

export function getToneDotClass(tone: ConduitTone, active: boolean, isLounge: boolean): string {
  if (!active) return isLounge ? 'bg-amber-300/75' : 'bg-zinc-600';
  switch (tone) {
    case 'rose':
      return 'bg-[#fb7185]';
    case 'amber':
      return 'bg-[#fbbf24] animate-pulse';
    case 'sky':
      return 'bg-[#38bdf8]';
    case 'emerald':
      return 'bg-[#34d399]';
    default:
      return 'bg-zinc-400';
  }
}
