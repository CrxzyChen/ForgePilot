import { isPrivatePresentationMatrixVersion } from './studio-presentation-numeric-cache.ts';

type Region = { objectId: string; left: number; top: number; right: number; bottom: number; boundsEdges?: number[][][] };
const copy = (region: Region | null): Region | null => region && ({ ...region,
  ...(region.boundsEdges ? { boundsEdges: region.boundsEdges.map(edge => edge.map(point => [...point])) } : {}) });
/** Context-owned derived numeric results only; callbacks and resources never retained. */
export class StudioBoundsProjectionCache {
  private readonly rows = new Map<string, { values: unknown[]; region: Region | null; bytes: number; projection?: object; model?: object }>();
  private readonly seen = new Set<string>();
  private bytes = 0;
  private prepared = 0;
  private reused = 0;
  begin() { this.seen.clear(); }
  get(key: string, values: readonly unknown[], compute: () => Region | null): Region | null {
    const previous = this.rows.get(key);
    if (previous && !previous.projection && previous.values.length === values.length &&
      values.every((value, i) => Object.is(value, previous.values[i]))) {
      this.seen.add(key); this.reused++; return copy(previous.region);
    }
    return this.store(key, values, compute(), previous);
  }
  /** Exact private numeric versions replace repeated matrix-lane keys. */
  getProjected(key: string, values: readonly unknown[], projection: object, model: object, compute: () => Region | null): Region | null {
    const previous = this.rows.get(key);
    if (previous?.projection && previous.projection === projection && previous.model === model &&
      previous.values.length === values.length && values.every((value, i) => Object.is(value, previous.values[i]))) {
      this.seen.add(key); this.reused++; return copy(previous.region);
    }
    if (!isPrivatePresentationMatrixVersion(projection) || !isPrivatePresentationMatrixVersion(model))
      throw Error('STUDIO_BOUNDS_MATRIX_VERSION_INVALID');
    return this.store(key, values, compute(), previous, projection, model);
  }
  private store(key: string, values: readonly unknown[], region: Region | null, previous: { bytes: number } | undefined, projection?: object, model?: object): Region | null {
    this.prepared++;
    const bytes = key.length * 2 + values.reduce<number>((sum, value) =>
      sum + (typeof value === 'string' ? value.length * 2 + 32 : 8), 0) + 512 +
      (projection ? 256 : 0) + (region?.objectId.length ?? 0) * 2 +
      (region?.boundsEdges?.reduce((sum, edge) => sum + 128 + edge.reduce((n, point) => n + 64 + point.length * 8, 0), 0) ?? 0);
    const next = this.bytes - (previous?.bytes ?? 0) + bytes;
    if ((previous || this.rows.size < 4096) && next <= 4 * 1024 * 1024) {
      this.rows.set(key, { values: [...values], region: copy(region), bytes, projection, model }); this.bytes = next;
      this.seen.add(key);
    } else if (previous) { this.rows.delete(key); this.seen.delete(key); this.bytes -= previous.bytes; }
    return region;
  }
  finish() {
    for (const [key, row] of this.rows) if (!this.seen.has(key)) { this.rows.delete(key); this.bytes -= row.bytes; }
    this.seen.clear();
  }
  clear() { this.rows.clear(); this.seen.clear(); this.bytes = 0; }
  report() { return { prepared: this.prepared, reused: this.reused, entries: this.rows.size, retainedBytesEstimate: this.bytes }; }
}
