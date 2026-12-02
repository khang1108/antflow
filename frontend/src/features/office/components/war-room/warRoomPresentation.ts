import type { WarRoomTone } from '../../state/warRoomChat';

export const ROLE_NAME_COLOR: Readonly<Record<string, string>> = {
  'threat-intel-digest': '#38bdf8',
  'anomaly-triage': '#fbbf24',
  'surface-mapper': '#2dd4bf',
  'Red Team': '#fb7185',
  'Blue Team': '#34d399',
  'containment-reviewer': '#fbbf24',
  'gatekeeper-reviewer': '#38bdf8',
  Arbiter: '#e4e4e7',
};

export const ROLE_FALLBACK_INITIALS: Readonly<Record<string, string>> = {
  'threat-intel-digest': 'TI',
  'anomaly-triage': 'TH',
  'surface-mapper': 'RT',
  'Red Team': 'RO',
  'Blue Team': 'BT',
  'containment-reviewer': 'CO',
  'gatekeeper-reviewer': 'SG',
  Arbiter: 'AR',
};

export const TONE_QUOTE_ACCENT: Readonly<
  Record<WarRoomTone, { bar: string; title: string; tick: string; }>
> = {
  info: {
    bar: 'bg-zinc-400',
    title: 'text-zinc-200',
    tick: 'text-sky-400/80',
  },
  action: {
    bar: 'bg-sky-400',
    title: 'text-sky-300',
    tick: 'text-sky-400',
  },
  warn: {
    bar: 'bg-amber-400',
    title: 'text-amber-300',
    tick: 'text-amber-400',
  },
  success: {
    bar: 'bg-emerald-400',
    title: 'text-emerald-300',
    tick: 'text-emerald-400',
  },
  danger: {
    bar: 'bg-rose-400',
    title: 'text-rose-300',
    tick: 'text-rose-400',
  },
};

export function shortIncidentRef(incidentId: string): string {
  return incidentId.length > 18 ? `${incidentId.slice(0, 16)}…` : incidentId;
}

export function formatBubbleTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}
