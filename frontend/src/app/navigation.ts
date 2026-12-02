import {
  BookOpen,
  Building2,
  FileCheck2,
  FolderGit2,
  LayoutDashboard,
  Network,
  ScanSearch,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { AppRoute } from '@/store/useWorkforceStore';

export type NavGroup = 'command' | 'intel' | 'workforce';

export interface NavItem {
  id: AppRoute;
  label: string;
  icon: LucideIcon;
  group: NavGroup;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'command' },
  { id: 'campaigns', label: 'Campaigns', icon: ScanSearch, group: 'command' },
  { id: 'incidents', label: 'Incidents', icon: ShieldAlert, group: 'command' },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck, group: 'command' },
  { id: 'fleet-graph', label: 'Fleet Graph', icon: Network, group: 'intel' },
  { id: 'repositories', label: 'Repositories', icon: FolderGit2, group: 'intel' },
  { id: 'playbooks', label: 'Playbooks', icon: BookOpen, group: 'intel' },
  { id: 'watchdog', label: 'Signal Sources', icon: Radar, group: 'intel' },
  { id: 'policies', label: 'Policies', icon: FileCheck2, group: 'workforce' },
  { id: 'response-team', label: 'Response Team', icon: Users, group: 'workforce' },
  { id: 'office', label: '3D Office', icon: Building2, group: 'workforce' },
];

export const ROUTE_TITLES: Record<AppRoute, string> = {
  office: '3D Virtual Office',
  overview: 'Overview',
  'fleet-graph': 'Fleet Knowledge Graph',
  repositories: 'Repositories & Service Pods',
  'repository-detail': 'Repository Detail',
  'incident-preview': 'Incident Feedback Preview',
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
