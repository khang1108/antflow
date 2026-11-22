import {
  ClipboardList,
  FileCheck2,
  GitPullRequest,
  LayoutDashboard,
  MessageSquare,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { AppRoute } from '@/store/useWorkforceStore';

export interface NavItem {
  id: AppRoute;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'incidents', label: 'Incidents', icon: ShieldAlert },
  { id: 'watchdog', label: 'Watchdog', icon: Radar },
  { id: 'workforce', label: 'Digital Workers', icon: Users },
  { id: 'sessions', label: 'Sessions', icon: MessageSquare },
  { id: 'assignments', label: 'Assignments', icon: ClipboardList },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'policies', label: 'Policies', icon: FileCheck2 },
  { id: 'deliverables', label: 'Deliverables / PRs', icon: GitPullRequest },
];

export const ROUTE_TITLES: Record<AppRoute, string> = {
  canvas: '3D Virtual Office',
  overview: 'Overview',
  incidents: 'Incidents',
  'incident-command': 'Incident Command',
  watchdog: 'Watchdog',
  workforce: 'Digital Workers',
  profile: 'Worker Profile',
  sessions: 'Sessions',
  assignments: 'Assignments',
  approvals: 'Approvals',
  policies: 'Remediation Policies',
  deliverables: 'Deliverables / PRs',
  settings: 'Settings',
};
