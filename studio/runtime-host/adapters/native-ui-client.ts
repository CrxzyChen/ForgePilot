import { NativeRuntimeClient } from './native-runtime-client.ts';
import type { NativeClientOptions } from './native-runtime-client.ts';

/** UI geometry and input execute in Rust. This host adapter owns only bounded
 * transport; composition chooses the executable and owns the session/revision.
 * It does not automatically restart or replay input after an uncertain outcome. */
export function createNativeUiClient(
  options: Pick<
    NativeClientOptions,
    | 'executable'
    | 'projectRoot'
    | 'transport'
    | 'timeoutMs'
    | 'maxQueuedRequests'
  >,
) {
  return new NativeRuntimeClient({
    ...options,
    protocol: 'native-ui-session/1',
    maxFrameBytes: 4 * 1024 * 1024,
    timeoutMs: options.timeoutMs ?? 5000,
    maxQueuedRequests: options.maxQueuedRequests ?? 16,
  });
}
