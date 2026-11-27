import type * as THREE from 'three';
import { OFFICE_TOKENS } from '../model/tokens';
import type { WorkerStatus } from '../model/types';

export const EFFECT_CONFIG = {
  selectedRingColor: '#f4f4f5',
  hoveredRingColor: '#a1a1aa',
  pulseSpeed: 5,
  offlineOpacity: 0.55,
} as const;

export function applySelectionRingEffect(
  ringMesh: THREE.Mesh,
  ringMat: THREE.MeshBasicMaterial,
  state: {
    isSelected: boolean;
    isHovered: boolean;
    status: WorkerStatus;
    elapsedSec: number;
  },
): void {
  const pulse =
    0.72 + Math.sin(state.elapsedSec * EFFECT_CONFIG.pulseSpeed) * 0.18;

  if (state.isSelected) {
    ringMesh.visible = true;
    ringMat.color.set(EFFECT_CONFIG.selectedRingColor);
    ringMat.opacity = 0.96;
    ringMesh.scale.setScalar(1.06);
  } else if (state.isHovered) {
    ringMesh.visible = true;
    ringMat.color.set(EFFECT_CONFIG.hoveredRingColor);
    ringMat.opacity = 0.82;
    ringMesh.scale.setScalar(1.0);
  } else if (state.status === 'error') {
    ringMesh.visible = true;
    ringMat.color.set(OFFICE_TOKENS.error);
    ringMat.opacity = pulse;
    ringMesh.scale.setScalar(1.04);
  } else if (state.status === 'waiting') {
    ringMesh.visible = true;
    ringMat.color.set(OFFICE_TOKENS.warning);
    ringMat.opacity = pulse;
    ringMesh.scale.setScalar(0.98);
  } else {
    ringMesh.visible = false;
  }
}

export function applyStatusMaterialEffect(
  bodyMaterials: readonly THREE.Material[],
  status: WorkerStatus,
): void {
  const isOffline = status === 'offline';
  const opacity = isOffline ? EFFECT_CONFIG.offlineOpacity : 1.0;

  for (const mat of bodyMaterials) {
    mat.transparent = isOffline;
    mat.opacity = opacity;
  }
}
