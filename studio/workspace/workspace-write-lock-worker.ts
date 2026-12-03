import { createServer } from 'node:net';
import { parentPort } from 'node:worker_threads';

// Private, fixed-function OS mutex host. It accepts no project code or data.
parentPort!.on(
  'message',
  ({ path, shared }: { path: string; shared: SharedArrayBuffer }) => {
    const state = new Int32Array(shared);
    const signal = (code: number) => {
      Atomics.store(state, 0, code);
      Atomics.notify(state, 0);
    };
    // Presentation reconciliation and authoring share this mutex. Allow brief
    // contention without asking the agent to resubmit an entire operation.
    // Stay below the caller's 2s watchdog; never steal a live owner's pipe.
    const deadline = performance.now() + 500;
    const acquire = () => {
      if (Atomics.load(state, 1)) return signal(3);
      const server = createServer((socket) => socket.destroy());
      server.once('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE' && performance.now() < deadline) {
          setTimeout(acquire, 10);
        } else signal(error.code === 'EADDRINUSE' ? 2 : 4);
      });
      server.listen(path, () => {
        // The caller may have timed out before listen completed. Never retain its lock.
        if (Atomics.load(state, 1)) return server.close(() => signal(3));
        signal(1);
        const waiter = Atomics.waitAsync(state, 1, 0);
        void Promise.resolve(waiter.value).then(() =>
          server.close(() => signal(3)),
        );
      });
    };
    acquire();
  },
);
