import { AsyncSemaphore } from '../modules/security-engine/sandbox/dockerSandbox';

export interface JobQueue {
  enqueue(name: string, job: () => Promise<void>): void;
  /** Resolves once every job enqueued so far has settled. */
  idle(): Promise<void>;
}

export interface JobQueueOptions {
  concurrency?: number;
  onError?: (name: string, error: unknown) => void;
}

export function createJobQueue(options: JobQueueOptions = {}): JobQueue {
  const semaphore = new AsyncSemaphore(options.concurrency ?? 2);
  const pending = new Set<Promise<void>>();

  return {
    enqueue(name, job) {
      const task = (async () => {
        const release = await semaphore.acquire();
        try {
          await job();
        } catch (error) {
          options.onError?.(name, error);
        } finally {
          release();
        }
      })();
      pending.add(task);
      void task.finally(() => pending.delete(task));
    },

    async idle() {
      while (pending.size > 0) {
        await Promise.allSettled([...pending]);
      }
    },
  };
}
