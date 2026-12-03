import { NativeRuntimeClient } from "./native-runtime-client.ts";
import type { NativeClientOptions } from "./native-runtime-client.ts";
import { NativeUiProcessTransport } from './native-ui-process-transport.ts';

/** Explicit document2 geometry connection. The caller owns admitted resources,
 * source identity, session revisions and publication delivery. No auto replay. */
export function createNativeUiClientV2(
  options: Pick<
    NativeClientOptions,
    | "executable"
    | "projectRoot"
    | "transport"
    | "timeoutMs"
    | "maxQueuedRequests"
  >,
) {
  return new NativeRuntimeClient({
    ...options,
    transportFactory: () => new NativeUiProcessTransport(options.executable, options.projectRoot),
    protocol: "native-ui-session/2",
    maxFrameBytes: 8 * 1024 * 1024,
    timeoutMs: options.timeoutMs ?? 5000,
    maxQueuedRequests: options.maxQueuedRequests ?? 16,
  });
}
