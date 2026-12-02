import * as THREE from 'three';
import type { LogicalAction, WorkerStatus } from '../../model/types';

export interface CharacterVisualInstance {
  root: THREE.Group;
  pickTargets: THREE.Object3D[];
  playAction: (
    action: LogicalAction,
    options?: { speed?: number; transitionMs?: number },
  ) => void;
  setTransform: (x: number, y: number, z: number, rotationY: number) => void;
  setBodyScale: (sx: number, sy: number, sz: number) => void;
  setSelected: (selected: boolean) => void;
  setHovered: (hovered: boolean) => void;
  setStatusTint: (status: WorkerStatus) => void;
  setHologramMode: (enabled: boolean, accentHex?: string) => void;
  update: (
    delta: number,
    opts: { steppedRetro: boolean; reducedMotion: boolean },
  ) => void;
  getLabelWorldPosition: (target: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}
