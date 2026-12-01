import {
  BookOpen,
  Building2,
  Crosshair,
  FileCheck2,
  FolderGit2,
  LayoutDashboard,
  Network,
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
  { id: 'fleet-graph', label: 'Fleet Graph', icon: Network },
  { id: 'repositories', label: 'Repositories', icon: FolderGit2 },
  { id: 'incidents', label: 'Incidents', icon: ShieldAlert },
  { id: 'campaigns', label: 'Campaigns', icon: Crosshair },
  { id: 'playbooks', label: 'Playbooks', icon: BookOpen },
  { id: 'watchdog', label: 'Signal Sources', icon: Radar },
  { id: 'policies', label: 'Policies', icon: FileCheck2 },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'response-team', label: 'Response Team', icon: Users },
  { id: 'office', label: '3D Office', icon: Building2 },
];

export const ROUTE_TITLES: Record<AppRoute, string> = {
  office: '3D Virtual Office',
  overview: 'Overview',
  'fleet-graph': 'Fleet Knowledge Graph',
  repositories: 'Repositories & Service Pods',
  incidents: 'Incidents',
  'incident-command': 'Incident Command',
  campaigns: 'Red-team Campaigns',
  playbooks: 'Playbooks & Agents',
  watchdog: 'Signal Sources',
  'response-team': 'Response Team',
  profile: 'Worker Profile',
  approvals: 'Approvals',
  policies: 'Autonomy Policies',
  settings: 'Settings',
};
