import * as THREE from 'three';
import type { ProjectedWorkerLabel } from '../../model/types';
import type { AgentRuntime } from './types';

export function projectAgentLabels(
  camera: THREE.Camera,
  viewportWidth: number,
  viewportHeight: number,
  labelsScratch: ProjectedWorkerLabel[],
  agents: ReadonlyMap<string, AgentRuntime>,
  labelWorldVec: THREE.Vector3,
): ProjectedWorkerLabel[] {
  labelsScratch.length = 0;
  for (const agent of agents.values()) {
    agent.visual.getLabelWorldPosition(labelWorldVec);
    labelWorldVec.project(camera);
    const visible =
      labelWorldVec.z >= -1 &&
      labelWorldVec.z <= 1 &&
      labelWorldVec.x >= -1.05 &&
      labelWorldVec.x <= 1.05 &&
      labelWorldVec.y >= -1.05 &&
      labelWorldVec.y <= 1.05;

    const x = ((labelWorldVec.x + 1) / 2) * viewportWidth;
    const y = ((-labelWorldVec.y + 1) / 2) * viewportHeight;

    labelsScratch.push({
      workerId: agent.workerId,
      x,
      y,
      visible,
      status: agent.status,
      displayName: agent.displayName,
      badgeIcon: agent.badgeIcon,
    });
  }
  return labelsScratch;
}
