import type { CampusDepartment } from '../campusGrid';

export function makeFleetCommand(): CampusDepartment {
  return {
    id: 'dept:fleet-command',
    name: 'Fleet Command',
    kind: 'fleet_command',
    status: 'idle',
    workers: [{ role: 'Arbiter', effort: 'medium' }],
  };
}

export function makeRepo(id: string, displayName?: string): CampusDepartment {
  return {
    id: `dept:${id}`,
    name: id,
    displayName,
    kind: 'repo_department',
    targetId: id,
    status: 'idle',
    workers: [{ role: 'Red Team', effort: 'medium' }],
  };
}
