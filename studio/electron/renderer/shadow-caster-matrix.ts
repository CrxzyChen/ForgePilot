import { isPrivatePresentationMatrix } from './studio-presentation-numeric-cache.ts';

/** Synchronous shadow submission only. Shared caller scratch must still copy. */
export function shadowCasterMatrix(matrix: Float32Array): readonly number[] | Float32Array {
  return isPrivatePresentationMatrix(matrix) ? matrix : Array.from(matrix);
}
