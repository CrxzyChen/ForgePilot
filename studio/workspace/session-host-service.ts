import { NativeSessionHost as SessionWorkerHost } from '../runtime-host/native-session-host.ts';
import { createHostPresentationDecoders } from '../presentation/host-presentation-decoders.ts';

/** Control selects a fixed entry and installs derived-state decoders once per lease. */
export type NativeSessionHost = SessionWorkerHost;
export const NativeSessionHost = {
  get poolResidency() {
    return SessionWorkerHost.poolResidency;
  },
  shutdownIdleWorkers() {
    return SessionWorkerHost.shutdownIdleWorkers();
  },
  open(
    root: string,
    executable: string,
    options: Parameters<typeof SessionWorkerHost.open>[2] = {},
  ) {
    return SessionWorkerHost.open(root, executable, options, {
      workerUrl: import.meta.url.endsWith('.ts')
        ? new URL('./runtime-session-worker.ts', import.meta.url)
        : new URL('../native-session-worker/worker.js', import.meta.url),
      decoders: createHostPresentationDecoders,
    });
  },
};
