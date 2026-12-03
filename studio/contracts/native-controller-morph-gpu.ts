/** Private presentation packing. These texture columns are never public SDK IDs. */
export type NativeControllerMorphGpuInput = {
  profileHash: string;
  baseHash: string;
  targetIds: readonly [string, string];
  defaultWeights: readonly [number, number];
  deltas: Float32Array;
  partTransform: readonly number[] | null;
  inverseTransform: readonly number[] | null;
};
