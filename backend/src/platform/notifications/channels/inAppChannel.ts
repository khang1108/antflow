import type { NotificationChannel } from '../notifications.outbox';

// Delivery is committed by the dispatcher on the same outbox row; no external side effect.
export function createInAppChannel(): NotificationChannel {
  return { id: 'in_app', kind: 'in_app', async send(msg) {
    if (msg.channelId !== 'in_app' || msg.channelKind !== 'in_app') {
      throw new Error('Invalid in-app destination');
    }
  } };
}
