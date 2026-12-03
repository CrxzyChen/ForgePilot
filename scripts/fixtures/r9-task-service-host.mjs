import { TaskCoordinator, serveTasks } from '../../studio/tasks/index.ts';
import { setTimeout as delay } from 'node:timers/promises';
process.once('message', async (connection) => {
  await delay(200); // Force concurrent discovery clients to race their service starters.
  const coordinator = new TaskCoordinator();
  try {
    const service = await serveTasks({
      ...connection,
      coordinator,
      authorize() {},
      execute(_request, payload) {
        return {
          result: Promise.resolve({ pid: process.pid, payload }),
          closed: Promise.resolve(),
          cancel() {},
        };
      },
      error: (error) => ({
        code: error.code ?? 'TASK_FAILED',
        message: error.message,
      }),
    });
    process.send?.({ type: 'service', pid: process.pid, won: true });
    let idleAt = performance.now();
    const monitor = setInterval(() => {
      if (service.connectionCount() || coordinator.snapshot().length)
        idleAt = performance.now();
      else if (performance.now() - idleAt > 400) {
        clearInterval(monitor);
        coordinator.close();
        void service.close();
      }
    }, 50);
  } catch (error) {
    process.send?.({
      type: 'service',
      pid: process.pid,
      won: false,
      code: error.code,
    });
    coordinator.close();
  }
  if (process.connected) process.disconnect();
});
