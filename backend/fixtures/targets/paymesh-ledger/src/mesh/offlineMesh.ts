export interface PublishedMqMessage {
  queue: string;
  payload: string;
  publishedAt: string;
}

export type TopicMessageHandler = (payload: string) => Promise<void> | void;

const publishedMqMessages: PublishedMqMessage[] = [];
const topicHandlers = new Map<string, TopicMessageHandler[]>();

export function isOfflineMeshEnabled(): boolean {
  return (process.env.PAYMESH_OFFLINE_MESH ?? '1') === '1';
}

export const mqChannel = {
  sendToQueue(queue: string, payload: string | Buffer): boolean {
    const serialized = typeof payload === 'string' ? payload : payload.toString('utf8');
    if (isOfflineMeshEnabled()) {
      publishedMqMessages.push({
        queue,
        payload: serialized,
        publishedAt: new Date().toISOString(),
      });
      return true;
    }
    publishedMqMessages.push({
      queue,
      payload: serialized,
      publishedAt: new Date().toISOString(),
    });
    return true;
  },
};

export const consumer = {
  subscribe(opts: { topic: string }, handler?: TopicMessageHandler): void {
    const handlers = topicHandlers.get(opts.topic) ?? [];
    if (handler) {
      handlers.push(handler);
    }
    topicHandlers.set(opts.topic, handlers);
  },

  async dispatch(topic: string, payload: string): Promise<void> {
    const handlers = topicHandlers.get(topic) ?? [];
    for (const handler of handlers) {
      await handler(payload);
    }
  },
};

export function getPublishedMqMessages(): PublishedMqMessage[] {
  return [...publishedMqMessages];
}

export function resetOfflineMesh(): void {
  publishedMqMessages.length = 0;
}
