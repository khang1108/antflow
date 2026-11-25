import { randomUUID } from 'node:crypto';
import { ValidationError } from '../core/errors';
import type { CrossServiceAttackPath, CrossServiceLink } from '../engine/code-graph/fleetGraph';
import type { FleetGraphService } from '../engine/code-graph/fleetGraph.service';

export type DepartmentStatus = 'idle' | 'active' | 'negotiating';

export interface DepartmentRosterWorker {
  role: string;
  tier: 'fast' | 'strong';
}

export interface FleetDepartment {
  id: string;
  name: string;
  kind: 'fleet_command' | 'repo_department';
  targetId?: string;
  status: DepartmentStatus;
  workers: DepartmentRosterWorker[];
}

export type NegotiationMessageKind = 'proposal' | 'ack' | 'counter' | 'agreed';

export interface NegotiationMessage {
  id: string;
  fromDepartmentId: string;
  kind: NegotiationMessageKind;
  body: string;
  channelRef?: string;
  createdAt: string;
}

export interface FleetIncident {
  id: string;
  orgId: string;
  title: string;
  status: 'dispatched' | 'negotiating' | 'agreed';
  affectedDepartments: string[];
  sharedChannels: CrossServiceLink[];
  attackPaths: CrossServiceAttackPath[];
  negotiationThread: NegotiationMessage[];
  createdAt: string;
}

const CORE_8_ROLES: DepartmentRosterWorker[] = [
  { role: 'Watchdog Monitor', tier: 'fast' },
  { role: 'Intake Triage', tier: 'fast' },
  { role: 'Reachability Analyst', tier: 'fast' },
  { role: 'Red-Team Exploiter', tier: 'strong' },
  { role: 'Blue-Team Patcher', tier: 'strong' },
  { role: 'Trust Gatekeeper', tier: 'fast' },
  { role: 'Approval Coordinator', tier: 'fast' },
  { role: 'PR Publisher', tier: 'fast' },
];

/**
 * Coordinates per-repo 8-worker departments, top-level Fleet Command dispatch,
 * and a single shared peer-negotiation channel for cross-service fixes.
 */
export class FleetCoordinationService {
  private readonly incidentsByOrg = new Map<string, FleetIncident[]>();

  constructor(private readonly fleetGraphService: FleetGraphService) {}

  async listDepartments(orgId: string): Promise<FleetDepartment[]> {
    const { fleet } = await this.fleetGraphService.getFleetGraph(orgId);
    const incidents = this.incidentsByOrg.get(orgId) ?? [];
    const activeIncidents = incidents.filter((i) => i.status !== 'agreed');

    const negotiatingDepts = new Set<string>();
    const activeDepts = new Set<string>();
    for (const inc of activeIncidents) {
      for (const deptId of inc.affectedDepartments) {
        if (inc.status === 'negotiating') negotiatingDepts.add(deptId);
        else activeDepts.add(deptId);
      }
    }

    const fleetCommand: FleetDepartment = {
      id: 'fleet-command',
      name: 'Fleet Command',
      kind: 'fleet_command',
      status: activeIncidents.length > 0 ? 'active' : 'idle',
      workers: [{ role: 'Fleet Coordinator', tier: 'strong' }],
    };

    const repoDepts: FleetDepartment[] = fleet.services.map((svc) => ({
      id: `dept:${svc.targetId}`,
      name: svc.targetId,
      kind: 'repo_department',
      targetId: svc.targetId,
      status: negotiatingDepts.has(`dept:${svc.targetId}`)
        ? 'negotiating'
        : activeDepts.has(`dept:${svc.targetId}`)
          ? 'active'
          : 'idle',
      workers: CORE_8_ROLES.map((w) => ({ ...w })),
    }));

    return [fleetCommand, ...repoDepts];
  }

  listIncidents(orgId: string): FleetIncident[] {
    return this.incidentsByOrg.get(orgId) ?? [];
  }

  async dispatchIncident(
    orgId: string,
    input: {
      title: string;
      package?: string;
      symbols?: string[];
      targetId?: string;
      channel?: string;
    },
  ): Promise<FleetIncident> {
    const plan = await this.fleetGraphService.planFleetDispatch(orgId, input);
    const affectedDepartments = plan.affectedServices.map((s) => `dept:${s}`);
    const now = new Date().toISOString();

    const incident: FleetIncident = {
      id: `finc-${randomUUID().slice(0, 8)}`,
      orgId,
      title: input.title,
      status: affectedDepartments.length > 1 ? 'negotiating' : 'dispatched',
      affectedDepartments,
      sharedChannels: plan.sharedChannels,
      attackPaths: plan.attackPaths,
      negotiationThread: [
        {
          id: `msg-${randomUUID().slice(0, 8)}`,
          fromDepartmentId: 'fleet-command',
          kind: 'proposal',
          body: `Dispatched to ${plan.affectedServices.join(', ') || '0 services'}. Shared channels: ${
            plan.sharedChannels.map((c) => `${c.protocol}:${c.channelName}`).join(', ') || 'none'
          }.`,
          createdAt: now,
        },
      ],
      createdAt: now,
    };

    const list = this.incidentsByOrg.get(orgId) ?? [];
    list.unshift(incident);
    this.incidentsByOrg.set(orgId, list);
    return incident;
  }

  postNegotiationMessage(
    orgId: string,
    incidentId: string,
    input: {
      fromDepartmentId: string;
      kind: NegotiationMessageKind;
      body: string;
      channelRef?: string;
    },
  ): FleetIncident | null {
    const list = this.incidentsByOrg.get(orgId) ?? [];
    const incident = list.find((i) => i.id === incidentId);
    if (!incident) return null;

    if (
      input.fromDepartmentId !== 'fleet-command' &&
      !incident.affectedDepartments.includes(input.fromDepartmentId)
    ) {
      throw new ValidationError(
        `Department '${input.fromDepartmentId}' is not participating in incident '${incidentId}'`,
      );
    }

    const msg: NegotiationMessage = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      fromDepartmentId: input.fromDepartmentId,
      kind: input.kind,
      body: input.body,
      ...(input.channelRef ? { channelRef: input.channelRef } : {}),
      createdAt: new Date().toISOString(),
    };

    incident.negotiationThread.push(msg);
    if (input.kind === 'agreed') {
      incident.status = 'agreed';
    } else if (incident.status === 'dispatched') {
      incident.status = 'negotiating';
    }

    return incident;
  }
}
