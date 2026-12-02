import type { WorkerStatus } from '../types';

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
