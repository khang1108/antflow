import { approvalsApi } from '@/shared/api/policiesApi';
import { shieldApi } from '@/shared/api/shieldApi';
import { markUiMotionActive } from '@/shared/lib/uiMotionGate';
import { type AppRoute } from '@/store/useAppStore';
import {
  Settings as SettingsIcon,
  ShieldAlert,
  type LucideIcon
} from 'lucide-react';
import { NAV_ITEMS } from "../navigation";

export const DOCK_PINNED_STORAGE_KEY = 'antflow-dock-pinned-v2';

export const DOCK_HOVER_LEAVE_DELAY_MS = 90;

export const APPROVALS_POLL_INTERVAL_MS = 30_000;

export function applyDockExpandedDom(el: HTMLElement | null, expanded: boolean): void {
  if (!el) return;
  const prev = el.dataset.expanded === 'true';
  el.dataset.expanded = expanded ? 'true' : 'false';
  if (prev !== expanded) {
    markUiMotionActive(240);
  }
}

export function readInitialDockPinned(): boolean {
  try {
    return localStorage.getItem(DOCK_PINNED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function getRouteIcon(route: AppRoute): LucideIcon {
  const matched = NAV_ITEMS.find((item) => item.id === route);
  if (matched) return matched.icon;
  if (route === 'incident-command') return ShieldAlert;
  if (route === 'repository-detail') return NAV_ITEMS.find((item) => item.id === 'repositories')?.icon ?? SettingsIcon;
  return SettingsIcon;
}

export async function fetchPendingApprovalsCount(): Promise<number> {
  const [securityApprovals, pendingContainments] = await Promise.all([
    approvalsApi.list(),
    shieldApi.listPendingContainment(),
  ]);
  return (
    securityApprovals.filter((a) => a.status === 'pending').length +
    pendingContainments.length
  );
}
