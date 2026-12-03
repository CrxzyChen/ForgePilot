/** Host queue policy, independent of deterministic guest input/state formats.
 * v2 replaces the unversioned 1024-outstanding Studio limit with the frozen
 * 256-input performance profile. Accepted events are never coalesced or evicted.
 */
export const NATIVE_STUDIO_INPUT_POLICY = Object.freeze({
  version: 'native-studio-input-queue/2' as const,
  capacity: 256,
  perTick: 256,
  futureTicks: 64,
  accounting: 'queued-and-in-flight' as const,
  overflow: 'reject-new-input' as const,
});
export const NATIVE_STUDIO_STREAM_INPUT_POLICY = Object.freeze({
  ...NATIVE_STUDIO_INPUT_POLICY,
  version: 'native-studio-input-queue/3' as const,
  releaseReserve: 256,
  targetAdmission: 'native-authoritative' as const,
});
export type NativeStudioInputPolicy = typeof NATIVE_STUDIO_INPUT_POLICY | typeof NATIVE_STUDIO_STREAM_INPUT_POLICY;
