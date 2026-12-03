import { isPrivateRuntimeRenderData } from '../../workspace/native-runtime-publication.ts';
import { isPrivatePresentationMatrix } from './studio-presentation-numeric-cache.ts';

type MatrixRow<T> = { matrix: Float32Array; bytes: number } & (
  { borrow: (input: T) => Float32Array } |
  { borrow?: undefined; kind: string; values: unknown[] }
);

/** Frame-owned numeric preparation. Generic inputs are compared on every read. */
export class StudioFrameMatrixCache<T extends object> {
  private readonly prepare: (input: T) => Float32Array;
  private readonly rows = new Map<T, MatrixRow<T>>();
  private prepared = 0;
  private reused = 0;
  private retainedBytesEstimate = 0;
  readonly enabled: boolean;
  constructor(prepare: (input: T) => Float32Array, enabled = true) {
    this.prepare = prepare; this.enabled = enabled;
  }
  /** Renderer-internal read-only borrow for this presentation only. Consumers
   * must neither mutate nor retain the result. Generic get/getInto still copy. */
  borrowPrivate(input: T, resolve: (input: T) => Float32Array): Float32Array {
    if (!this.enabled) return resolve(input);
    const row = this.rows.get(input);
    if (row?.borrow === resolve) { this.reused++; return row.matrix; }
    // Only a proven immutable input can have a borrow row. Its frame-local hit
    // retains that admission; generic rows and new resolvers must still prove it.
    if (!isPrivateRuntimeRenderData(input)) return resolve(input);
    const matrix = resolve(input);
    if (!(matrix instanceof Float32Array) || matrix.length !== 16)
      throw Error('STUDIO_MATRIX_OUTPUT_SHAPE');
    this.prepared++;
    const bytes = matrix.byteLength + 256;
    const nextBytes = this.retainedBytesEstimate - (row?.bytes ?? 0) + bytes;
    if ((row || this.rows.size < 4096) && nextBytes <= 4 * 1024 * 1024) {
      const owned = isPrivatePresentationMatrix(matrix) ? matrix : matrix.slice();
      this.rows.set(input, { matrix: owned, bytes, borrow: resolve });
      this.retainedBytesEstimate = nextBytes;
      return owned;
    }
    return matrix;
  }
  get(input: T, kind: string, values: readonly unknown[]): Float32Array {
    return this.resolve(input, kind, values);
  }
  /** Copies into caller storage; private cached matrices never escape. */
  getInto(input: T, kind: string, values: readonly unknown[], output: Float32Array): Float32Array {
    if (!(output instanceof Float32Array) || output.length !== 16)
      throw Error('STUDIO_MATRIX_OUTPUT_SHAPE');
    return this.resolve(input, kind, values, output);
  }
  private resolve(input: T, kind: string, values: readonly unknown[], output?: Float32Array): Float32Array {
    const row = this.enabled ? this.rows.get(input) : undefined;
    if (row && !row.borrow && row.kind === kind && row.values.length === values.length
      && values.every((value, index) => Object.is(value, row.values[index]))) {
      this.reused++;
      if (output) { output.set(row.matrix); return output; }
      return row.matrix.slice();
    }
    const matrix = this.prepare(input); this.prepared++;
    const bytes = values.length * 8 + matrix.byteLength + 256;
    const nextBytes = this.retainedBytesEstimate - (row?.bytes ?? 0) + bytes;
    if (this.enabled && (row || this.rows.size < 4096) && nextBytes <= 4 * 1024 * 1024) {
      this.rows.set(input, { kind, values: [...values], matrix: matrix.slice(), bytes });
      this.retainedBytesEstimate = nextBytes;
    }
    if (output) { output.set(matrix); return output; }
    return matrix;
  }
  report() { return { prepared: this.prepared, reused: this.reused,
    entries: this.rows.size, retainedBytesEstimate: this.retainedBytesEstimate }; }
}
