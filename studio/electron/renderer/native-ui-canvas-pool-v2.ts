const IDLE_CANVAS_LIMIT = 64;

type Pool = {
  document: Document;
  idle: HTMLCanvasElement[];
  created: number;
  reused: number;
  discarded: number;
};
type Lease = { pool: Pool; active: boolean; lost: boolean };
const pools = new WeakMap<Document, Pool>();
const leases = new WeakMap<HTMLCanvasElement, Lease>();

function poolFor(document: Document): Pool {
  let pool = pools.get(document);
  if (!pool) {
    pool = { document, idle: [], created: 0, reused: 0, discarded: 0 };
    pools.set(document, pool);
  }
  return pool;
}

/** Retain only empty canvas shells, never a session's pixel storage or resources.
 * The document owns at most 64 idle shells; active storage remains charged to
 * NativeUiSurfaceV2. Resizing to zero resets the existing default 2D context. */
export function acquireNativeUiCanvasV2(document: Document): HTMLCanvasElement {
  const pool = poolFor(document);
  while (pool.idle.length) {
    const canvas = pool.idle.pop()!;
    const lease = leases.get(canvas)!;
    if (lease.lost || canvas.ownerDocument !== document || canvas.isConnected ||
        canvas.width !== 0 || canvas.height !== 0) {
      pool.discarded++;
      continue;
    }
    lease.active = true;
    pool.reused++;
    return canvas;
  }
  const canvas = document.createElement('canvas');
  const lease: Lease = { pool, active: true, lost: false };
  leases.set(canvas, lease);
  canvas.addEventListener('contextlost', () => {
    lease.lost = true;
    const index = pool.idle.indexOf(canvas);
    if (index >= 0) {
      pool.idle.splice(index, 1);
      pool.discarded++;
    }
  });
  pool.created++;
  return canvas;
}

/** Failed preparation may discard a shell even after its dimensions are zero. */
export function releaseNativeUiCanvasV2(canvas: HTMLCanvasElement, reusable = true): void {
  const lease = leases.get(canvas);
  if (!lease?.active) return;
  canvas.remove();
  if (canvas.width !== 0) canvas.width = 0;
  if (canvas.height !== 0) canvas.height = 0;
  // Removing width/height attributes would restore the default 300x150 bitmap.
  for (const name of canvas.getAttributeNames())
    if (name !== 'width' && name !== 'height') canvas.removeAttribute(name);
  lease.active = false;
  const { pool } = lease;
  if (reusable && !lease.lost && canvas.ownerDocument === pool.document &&
      pool.idle.length < IDLE_CANVAS_LIMIT) pool.idle.push(canvas);
  else pool.discarded++;
}

/** Internal work counters; no canvas identities cross the public protocol. */
export function nativeUiCanvasPoolWorkV2(document: Document) {
  const pool = pools.get(document);
  return {
    version: 'native-ui-canvas-pool/1' as const,
    limit: IDLE_CANVAS_LIMIT,
    idle: pool?.idle.length ?? 0,
    idlePixelBytes: (pool?.idle ?? []).reduce((bytes, c) => bytes + c.width * c.height * 4, 0),
    created: pool?.created ?? 0,
    reused: pool?.reused ?? 0,
    discarded: pool?.discarded ?? 0,
  };
}
