import * as THREE from 'three';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';

export interface CampusIslandPlacement {
  dept: FleetDepartment;
  x: number;
  z: number;
}

export interface ConduitMidpointAnchor {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  z: number;
  active: boolean;
}

export interface CampusConduitsHandle {
  root: THREE.Group;
  midpointAnchors: ConduitMidpointAnchor[];
  update: (elapsedSec: number) => void;
  dispose: () => void;
}
