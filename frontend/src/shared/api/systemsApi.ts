import { httpClient } from '@/shared/auth/authClient';
import type { HttpClient } from './httpClient';

// Design §14: a system is the unit a campaign attacks (one or more repositories that call each other).
// Mirrors backend api/v1/security/systems.routes.ts.

export interface SystemMemberDto {
  targetId: string;
  displayName: string;
  exposure: 'public' | 'internal';
}

export interface SystemLinkDto {
  producerTargetId: string;
  consumerTargetId: string;
  protocol: string;
  channelName: string;
  trustGap: boolean;
}

export interface SystemDto {
  systemId: string;
  members: SystemMemberDto[];
  links: SystemLinkDto[];
  /** `derived` = fleet-graph component; `override` = admin-defined group. */
  origin: 'derived' | 'override';
  /** Set when the system cannot run (e.g. more than 8 members); audits are refused. */
  error: string | null;
}

export interface SystemOverridesDto {
  groups: Array<{ targetIds: string[] }>;
}

export interface SystemsListDto {
  systems: SystemDto[];
  overrides: SystemOverridesDto;
}

export const MAX_SYSTEM_MEMBERS = 8;

export function createSystemsApi(client: HttpClient) {
  return {
    list: () => client.get<SystemsListDto>('/security/systems'),
    putOverrides: (overrides: SystemOverridesDto) => client.put<SystemsListDto>('/security/systems/overrides', overrides),
  };
}

export const systemsApi = createSystemsApi(httpClient);
