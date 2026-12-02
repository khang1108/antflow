import type { StageRoomId, WorldAnchor } from '../../model/types';

export function anchorInRoom(
  roomId: StageRoomId,
  centerX: number,
  centerZ: number,
  id: string,
  localX: number,
  localZ: number,
  rotationY: number,
  interactionType: WorldAnchor['interactionType'],
  pairedAnchorId?: string,
): WorldAnchor {
  return {
    id,
    zoneId: roomId,
    position: { x: centerX + localX, y: 0, z: centerZ + localZ },
    rotationY,
    interactionType,
    ...(pairedAnchorId ? { pairedAnchorId } : {}),
  };
}

export const CAMPUS_ANCHORS: readonly WorldAnchor[] = [
  // 1. Red Team Lab (-15, -12) — reused Docker Station interior (local coords match buildDockerStationRoom)
  anchorInRoom('red', -15, -12, 'red-console-01', 4.2, 2.4, 0, 'seat'),
  anchorInRoom('red', -15, -12, 'red-console-02', 6.8, 2.4, 0, 'seat'),
  anchorInRoom('red', -15, -12, 'red-console-03', -6.2, -2.1, 0, 'seat'),
  anchorInRoom('red', -15, -12, 'red-console-04', -6.2, 1.6, Math.PI, 'seat'),
  anchorInRoom('red', -15, -12, 'red-pod-01', -3.8, -4.4, -Math.PI / 2, 'review'),
  anchorInRoom('red', -15, -12, 'red-pod-02', -3.8, 4.1, -Math.PI / 2, 'review'),
  anchorInRoom('red', -15, -12, 'red-rack-01', 4.8, -3.6, Math.PI, 'review'),
  anchorInRoom('red', -15, -12, 'red-rack-02', 7.2, -3.6, Math.PI, 'review'),

  // 2. Blue Team Bay (+15, -12) — reused Coding Bay interior (8 desks + 8 seats + 2 collab stands)
  anchorInRoom('blue', 15, -12, 'blue-desk-01', -7.2, -5.4, 0, 'desk', 'blue-seat-01'),
  anchorInRoom('blue', 15, -12, 'blue-desk-02', -4.2, -5.4, 0, 'desk', 'blue-seat-02'),
  anchorInRoom('blue', 15, -12, 'blue-desk-03', 4.2, -5.4, 0, 'desk', 'blue-seat-03'),
  anchorInRoom('blue', 15, -12, 'blue-desk-04', 7.2, -5.4, 0, 'desk', 'blue-seat-04'),
  anchorInRoom('blue', 15, -12, 'blue-desk-05', -7.2, 3.6, 0, 'desk', 'blue-seat-05'),
  anchorInRoom('blue', 15, -12, 'blue-desk-06', -4.2, 3.6, 0, 'desk', 'blue-seat-06'),
  anchorInRoom('blue', 15, -12, 'blue-desk-07', 4.2, 3.6, 0, 'desk', 'blue-seat-07'),
  anchorInRoom('blue', 15, -12, 'blue-desk-08', 7.2, 3.6, 0, 'desk', 'blue-seat-08'),

  anchorInRoom('blue', 15, -12, 'blue-seat-01', -7.2, -4.2, Math.PI, 'seat', 'blue-desk-01'),
  anchorInRoom('blue', 15, -12, 'blue-seat-02', -4.2, -4.2, Math.PI, 'seat', 'blue-desk-02'),
  anchorInRoom('blue', 15, -12, 'blue-seat-03', 4.2, -4.2, Math.PI, 'seat', 'blue-desk-03'),
  anchorInRoom('blue', 15, -12, 'blue-seat-04', 7.2, -4.2, Math.PI, 'seat', 'blue-desk-04'),
  anchorInRoom('blue', 15, -12, 'blue-seat-05', -7.2, 4.8, Math.PI, 'seat', 'blue-desk-05'),
  anchorInRoom('blue', 15, -12, 'blue-seat-06', -4.2, 4.8, Math.PI, 'seat', 'blue-desk-06'),
  anchorInRoom('blue', 15, -12, 'blue-seat-07', 4.2, 4.8, Math.PI, 'seat', 'blue-desk-07'),
  anchorInRoom('blue', 15, -12, 'blue-seat-08', 7.2, 4.8, Math.PI, 'seat', 'blue-desk-08'),
  anchorInRoom('blue', 15, -12, 'blue-stand-01', -5.7, 0.2, 0, 'collab'),
  anchorInRoom('blue', 15, -12, 'blue-stand-02', 5.7, 0.2, 0, 'collab'),

  // 3. Arbiter Chamber (-15, +12) — reused Knowledge Lab interior
  anchorInRoom('arbiter', -15, 12, 'arbiter-holo-01', -2.3, 0, Math.PI / 2, 'collab'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-holo-02', 2.3, 0, -Math.PI / 2, 'collab'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-holo-03', 0, 2.3, Math.PI, 'collab'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-seat-01', -5.0, -3.4, Math.PI, 'seat'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-seat-02', 4.0, -3.4, Math.PI, 'seat'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-vault-01', 6.2, -4.8, Math.PI / 2, 'review'),

  // 4. Threat Intel Tower (+15, +12) — reused Radar Tower interior
  anchorInRoom('intel', 15, 12, 'intel-console-01', -4.2, -2.4, Math.PI, 'seat'),
  anchorInRoom('intel', 15, 12, 'intel-console-02', -1.0, -2.4, Math.PI, 'seat'),
  anchorInRoom('intel', 15, 12, 'intel-console-03', 2.2, -2.4, Math.PI, 'seat'),
  anchorInRoom('intel', 15, 12, 'intel-map-01', -3.2, 1.4, -Math.PI / 2, 'collab'),
  anchorInRoom('intel', 15, 12, 'intel-map-02', -5.4, 3.5, Math.PI, 'collab'),
  anchorInRoom('intel', 15, 12, 'intel-watch-01', 5.4, 2.5, -Math.PI / 4, 'review'),
];

export const CAMPUS_ANCHORS_BY_ID: ReadonlyMap<string, WorldAnchor> = new Map(
  CAMPUS_ANCHORS.map((anchor) => [anchor.id, anchor]),
);
