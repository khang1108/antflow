import {
  BookOpen,
  Building2,
  FileCheck2,
  FlaskConical,
  FolderGit2,
  LayoutDashboard,
  Network,
  ScanSearch,
  Radar,
  ShieldAlert,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { AppRoute } from '@/store/useAppStore';

export type NavGroup = 'command' | 'intel' | 'operations';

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
  { id: 'policies', label: 'Policies', icon: FileCheck2, group: 'operations' },
  { id: 'office', label: '3D Office', icon: Building2, group: 'operations' },
  { id: 'target-brief', label: 'Target Brief', icon: FlaskConical, group: 'operations' },
];

export const ROUTE_TITLES: Record<AppRoute, string> = {
  office: '3D Virtual Office',
  overview: 'Overview',
  'fleet-graph': 'Fleet Knowledge Graph',
  repositories: 'Repositories & Service Pods',
  'repository-detail': 'Repository Detail',
  incidents: 'Incidents',
  'incident-command': 'Incident Command',
  campaigns: 'Red-team Campaigns',
  playbooks: 'Playbooks & Agents',
  watchdog: 'Signal Sources',
  approvals: 'Approvals',
  policies: 'Autonomy Policies',
  'target-brief': 'PayMesh Target Brief',
  settings: 'Settings',
};
