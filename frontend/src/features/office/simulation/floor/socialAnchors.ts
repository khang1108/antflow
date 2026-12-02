import type { WorldAnchor } from '../../model/types';

export const meetingSlots: WorldAnchor[] = [
  ...[-5.1, -4.05, -3.0, -1.95].map((z, idx) => ({
    id: `meeting-0${idx + 1}`,
    zoneId: 'meeting_room' as const,
    position: { x: 5.15, y: 0, z },
    rotationY: Math.PI / 2,
    interactionType: 'meeting' as const,
  })),
  ...[-5.1, -4.05, -3.0, -1.95].map((z, idx) => ({
    id: `meeting-0${idx + 5}`,
    zoneId: 'meeting_room' as const,
    position: { x: 9.85, y: 0, z },
    rotationY: -Math.PI / 2,
    interactionType: 'meeting' as const,
  })),
  {
    id: 'meeting-09',
    zoneId: 'meeting_room',
    position: { x: 7.5, y: 0, z: -6.65 },
    rotationY: 0,
    interactionType: 'meeting',
  },
  {
    id: 'meeting-10',
    zoneId: 'meeting_room',
    position: { x: 7.5, y: 0, z: -0.35 },
    rotationY: Math.PI,
    interactionType: 'meeting',
  },
];

export const collabSlots: WorldAnchor[] = [
  {
    id: 'collab-01',
    zoneId: 'collab_hub',
    position: { x: -1.05, y: 0, z: 5.8 },
    rotationY: Math.PI / 2,
    interactionType: 'collab',
  },
  {
    id: 'collab-02',
    zoneId: 'collab_hub',
    position: { x: 0.2, y: 0, z: 4.35 },
    rotationY: 0,
    interactionType: 'collab',
  },
  {
    id: 'collab-03',
    zoneId: 'collab_hub',
    position: { x: 1.4, y: 0, z: 4.35 },
    rotationY: 0,
    interactionType: 'collab',
  },
  {
    id: 'collab-04',
    zoneId: 'collab_hub',
    position: { x: 0.8, y: 0, z: 7.25 },
    rotationY: Math.PI,
    interactionType: 'collab',
  },
];

export const reviewSlots: WorldAnchor[] = [
  {
    id: 'review-01',
    zoneId: 'review_corner',
    position: { x: -9.1, y: 0, z: 4.95 },
    rotationY: 0,
    interactionType: 'review',
  },
  {
    id: 'review-02',
    zoneId: 'review_corner',
    position: { x: -7.7, y: 0, z: 4.95 },
    rotationY: 0,
    interactionType: 'review',
  },
];

export const breakSlots: WorldAnchor[] = [
  {
    id: 'break-01',
    zoneId: 'coffee_corner',
    position: { x: 9.55, y: 0, z: 5.15 },
    rotationY: Math.PI / 2,
    interactionType: 'break',
  },
  {
    id: 'break-02',
    zoneId: 'coffee_corner',
    position: { x: 7.0, y: 0, z: 5.55 },
    rotationY: Math.PI / 3,
    interactionType: 'break',
  },
  {
    id: 'break-03',
    zoneId: 'coffee_corner',
    position: { x: 8.2, y: 0, z: 4.75 },
    rotationY: 0,
    interactionType: 'break',
  },
];

export const queueSlots: WorldAnchor[] = [-8.0, -5.0, -2.0, 1.0, 4.0, 7.0].map((x, idx) => ({
  id: `queue-0${idx + 1}`,
  zoneId: 'entrance_corridor',
  position: { x, y: 0, z: 2.65 },
  rotationY: 0,
  interactionType: 'queue',
}));
