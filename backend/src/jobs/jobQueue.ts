import { AsyncSemaphore } from '../modules/security-engine/sandbox/dockerSandbox';

export interface JobQueue {
  /**
   * Enqueues `job` under `name`. A name that is already queued or running is not enqueued
   * again (returns false), so two triggers for the same incident cannot run its pipeline twice
   * in parallel.
   */
  enqueue(name: string, job: () => Promise<void>): boolean;
  /** True while a job with this name is queued or running. */
  has(name: string): boolean;
  /** Resolves once every job enqueued so far has settled. */
  idle(): Promise<void>;
}

export interface JobQueueOptions {
  concurrency?: number;
  onError?: (name: string, error: unknown) => void;
}

export function createJobQueue(options: JobQueueOptions = {}): JobQueue {
  const semaphore = new AsyncSemaphore(options.concurrency ?? 2);
  const active = new Map<string, Promise<void>>();

  return {
    enqueue(name, job) {
      if (active.has(name)) return false;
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
      active.set(name, task);
      void task.finally(() => {
        if (active.get(name) === task) active.delete(name);
      });
      return true;
    },

    has(name) {
      return active.has(name);
    },

    async idle() {
      while (active.size > 0) {
        await Promise.allSettled([...active.values()]);
      }
    },
  };
}
