import type { WorldAnchor } from '../../model/types';
import {
  podADesks,
  podASeats,
  podBDesks,
  podBSeats,
} from './workstations';
import {
  meetingSlots,
  collabSlots,
  reviewSlots,
  breakSlots,
  queueSlots,
} from './socialAnchors';
import { CAMPUS_ANCHORS } from '../campusLayout';

export const SERVICE_POD_STATIONS: readonly WorldAnchor[] = [
  {
    id: 'pod-graphify',
    zoneId: 'service_pod',
    position: { x: 0, y: 0, z: -0.5 },
    rotationY: 0,
    interactionType: 'collab',
  },
  {
    id: 'pod-sandbox',
    zoneId: 'service_pod',
    position: { x: -7.2, y: 0, z: -4.2 },
    rotationY: Math.PI / 4,
    interactionType: 'seat',
  },
  {
    id: 'pod-worktree',
    zoneId: 'service_pod',
    position: { x: 7.2, y: 0, z: -4.2 },
    rotationY: -Math.PI / 4,
    interactionType: 'seat',
  },
  {
    id: 'pod-gateway',
    zoneId: 'service_pod',
    position: { x: 7.2, y: 0, z: 4.2 },
    rotationY: (-3 * Math.PI) / 4,
    interactionType: 'seat',
  },
  {
    id: 'pod-canary',
    zoneId: 'service_pod',
    position: { x: -7.2, y: 0, z: 4.2 },
    rotationY: (3 * Math.PI) / 4,
    interactionType: 'seat',
  },
  {
    id: 'pod-duel-red',
    zoneId: 'service_pod',
    position: { x: -1.6, y: 0, z: 4.2 },
    rotationY: Math.PI / 2,
    interactionType: 'collab',
  },
  {
    id: 'pod-duel-blue',
    zoneId: 'service_pod',
    position: { x: 1.6, y: 0, z: 4.2 },
    rotationY: -Math.PI / 2,
    interactionType: 'collab',
  },
];

export const OFFICE_ANCHORS: readonly WorldAnchor[] = [
  ...podADesks,
  ...podASeats,
  ...podBDesks,
  ...podBSeats,
  ...meetingSlots,
  ...collabSlots,
  ...reviewSlots,
  ...breakSlots,
  ...queueSlots,
  ...SERVICE_POD_STATIONS,
  ...CAMPUS_ANCHORS,
];

export const OFFICE_ANCHORS_BY_ID: ReadonlyMap<string, WorldAnchor> = new Map(
  OFFICE_ANCHORS.map((anchor) => [anchor.id, anchor]),
);
