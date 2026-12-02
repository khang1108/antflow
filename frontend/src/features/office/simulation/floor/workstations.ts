import type { WorldAnchor } from '../../model/types';

export const POD_X_POSITIONS = [-10.0, -7.6, -5.2, -2.8, -0.4] as const;

export const POD_A_DESK_Z = -5.0;

export const POD_A_SEAT_Z = -6.05;

export const POD_B_DESK_Z = -0.2;

export const POD_B_SEAT_Z = -1.25;

export const podADesks: WorldAnchor[] = POD_X_POSITIONS.map((x, idx) => {
  const n = String(idx + 1).padStart(2, '0');
  return {
    id: `desk-a-${n}`,
    zoneId: 'workstations_a',
    position: { x, y: 0, z: POD_A_DESK_Z },
    rotationY: 0,
    interactionType: 'desk',
    pairedAnchorId: `seat-a-${n}`,
  };
});

export const podASeats: WorldAnchor[] = POD_X_POSITIONS.map((x, idx) => {
  const n = String(idx + 1).padStart(2, '0');
  return {
    id: `seat-a-${n}`,
    zoneId: 'workstations_a',
    position: { x, y: 0, z: POD_A_SEAT_Z },
    rotationY: 0,
    interactionType: 'seat',
    pairedAnchorId: `desk-a-${n}`,
  };
});

export const podBDesks: WorldAnchor[] = POD_X_POSITIONS.map((x, idx) => {
  const n = String(idx + 1).padStart(2, '0');
  return {
    id: `desk-b-${n}`,
    zoneId: 'workstations_b',
    position: { x, y: 0, z: POD_B_DESK_Z },
    rotationY: 0,
    interactionType: 'desk',
    pairedAnchorId: `seat-b-${n}`,
  };
});

export const podBSeats: WorldAnchor[] = POD_X_POSITIONS.map((x, idx) => {
  const n = String(idx + 1).padStart(2, '0');
  return {
    id: `seat-b-${n}`,
    zoneId: 'workstations_b',
    position: { x, y: 0, z: POD_B_SEAT_Z },
    rotationY: 0,
    interactionType: 'seat',
    pairedAnchorId: `desk-b-${n}`,
  };
});

export const WORKSTATION_PAIRS: readonly { deskAnchorId: string; seatAnchorId: string }[] = [
  ...podADesks.map((d, idx) => ({
    deskAnchorId: d.id,
    seatAnchorId: podASeats[idx]!.id,
  })),
  ...podBDesks.map((d, idx) => ({
    deskAnchorId: d.id,
    seatAnchorId: podBSeats[idx]!.id,
  })),
];
