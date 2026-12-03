import { startAnimationQueryWorker } from './animation-query-executor.ts';
import type { AnimationQueryInput, buildAnimationQuery } from './animation-query-worker.ts';
import type { TaskExecution, TaskProgress } from '../tasks/index.ts';

export function executeAnimationTask(
  input: AnimationQueryInput,
): TaskExecution<ReturnType<typeof buildAnimationQuery>> {
  const listeners = new Set<(progress: TaskProgress) => void>();
  const task = startAnimationQueryWorker(input, {
    onProgress: (phase) => {
      for (const listener of listeners) listener({ phase });
    },
  });
  return {
    ...task,
    subscribeProgress(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
