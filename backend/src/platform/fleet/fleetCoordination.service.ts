import { randomUUID } from 'node:crypto';
import { ValidationError } from '../../core/errors';
import type { ReasoningEffort } from '../../contracts/reasoningEffort';
import type { TargetLanguage } from '../../contracts/types';
import type { CrossServiceAttackPath, CrossServiceLink } from '../../engine/code-graph/fleetGraph';
import type { FleetGraphService } from './fleetGraph.service';
import type { SecurityTargetsRepository } from '../targets/targets.repository';

export type DepartmentStatus = 'idle' | 'active' | 'negotiating';

export interface DepartmentRosterWorker {
  role: string;
  effort: ReasoningEffort;
}

export interface FleetDepartment {
  id: string;
  name: string;
  displayName?: string;
  language?: TargetLanguage;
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
  { role: 'Watchdog Monitor', effort: 'low' },
  { role: 'Intake Triage', effort: 'low' },
  { role: 'Reachability Analyst', effort: 'low' },
  { role: 'Red-Team Exploiter', effort: 'medium' },
  { role: 'Blue-Team Patcher', effort: 'medium' },
  { role: 'Trust Gatekeeper', effort: 'low' },
  { role: 'Approval Coordinator', effort: 'low' },
  { role: 'PR Publisher', effort: 'low' },
];

/**
 * Coordinates per-repo 8-worker departments, top-level Fleet Command dispatch,
 * and a single shared peer-negotiation channel for cross-service fixes.
 */
export class FleetCoordinationService {
  private readonly incidentsByOrg = new Map<string, FleetIncident[]>();

  constructor(
    private readonly fleetGraphService: FleetGraphService,
    private readonly targetsRepo?: Pick<SecurityTargetsRepository, 'listByOrg'>,
  ) {}

  async listDepartments(orgId: string): Promise<FleetDepartment[]> {
    const [{ fleet }, registeredTargets] = await Promise.all([
      this.fleetGraphService.getFleetGraph(orgId),
      this.targetsRepo ? this.targetsRepo.listByOrg(orgId) : Promise.resolve([]),
    ]);
    const targetById = new Map(registeredTargets.map((t) => [t.targetId, t]));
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
      workers: [{ role: 'Fleet Coordinator', effort: 'medium' }],
    };

    const buildRepoDepartment = (targetId: string): FleetDepartment => {
      const rec = targetById.get(targetId);
      const deptId = `dept:${targetId}`;
      return {
        id: deptId,
        name: targetId,
        ...(rec
          ? {
              displayName: rec.displayName,
              language: rec.manifest.runtime.language,
            }
          : {}),
        kind: 'repo_department',
        targetId,
        status: negotiatingDepts.has(deptId)
          ? 'negotiating'
          : activeDepts.has(deptId)
            ? 'active'
            : 'idle',
        workers: CORE_8_ROLES.map((w) => ({ ...w })),
      };
    };

    const seenTargets = new Set<string>();
    const repoDepts: FleetDepartment[] = [];
    for (const svc of fleet.services) {
      seenTargets.add(svc.targetId);
      repoDepts.push(buildRepoDepartment(svc.targetId));
    }
    for (const rec of registeredTargets) {
      if (seenTargets.has(rec.targetId)) continue;
      seenTargets.add(rec.targetId);
      repoDepts.push(buildRepoDepartment(rec.targetId));
    }

    return [fleetCommand, ...repoDepts];
  }

  removeDepartmentState(orgId: string, targetId: string): void {
    const deptId = `dept:${targetId}`;
    const existing = this.incidentsByOrg.get(orgId);
    if (!existing || existing.length === 0) return;

    const updated: FleetIncident[] = [];
    for (const inc of existing) {
      if (!inc.affectedDepartments.includes(deptId)) {
        updated.push(inc);
        continue;
      }
      const nextAffected = inc.affectedDepartments.filter((d) => d !== deptId);
      if (nextAffected.length > 0) {
        updated.push({ ...inc, affectedDepartments: nextAffected });
      }
    }

    if (updated.length === 0) {
      this.incidentsByOrg.delete(orgId);
    } else {
      this.incidentsByOrg.set(orgId, updated);
    }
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
