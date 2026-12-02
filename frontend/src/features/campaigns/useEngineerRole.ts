import { useWorkforceStore } from '@/store/useWorkforceStore';

/** Design §10: steering, rules of engagement, feedback and activation decisions are engineer-only (enforced by the backend). */
export function useEngineerRole(): boolean {
  return useWorkforceStore((s) => (s.authSession?.principal.roles ?? []).some((r) => r === 'org_admin' || r === 'security_engineer'));
}

export function formatUsd(value: number | null): string {
  if (value === null) return 'n/a';
  return value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}
