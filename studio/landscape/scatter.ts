import { createHash } from 'node:crypto';
import { ModelDocumentError } from '../contracts/model-error.ts';

type V2 = [number, number];
type Area = { id: string; min: V2; max: V2 };
type Exclusion =
  | { kind: 'disc'; center: V2; radius: number }
  | { kind: 'box'; min: V2; max: V2 }
  | { kind: 'corridor'; points: V2[]; radius: number };
export type ScatterSource = {
  version: 'landscape-distribution/1';
  namespace: string;
  seed: number;
  spacing: number;
  jitter: number;
  density: number;
  patchScale: number;
  patchiness: number;
  minDistance: number;
  maxInstances: number;
  y: number;
  regions: Area[];
  cells: Area[];
  exclusions: Exclusion[];
  prototypes: { resourceId: string; weight: number; scale: V2 }[];
};
function fail(path: string, message: string): never {
  throw new ModelDocumentError('LANDSCAPE_DISTRIBUTION_INVALID', path, message);
}
function object(
  value: unknown,
  keys: string[],
  path: string,
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail(path, 'Expected object.');
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(v, k))
  )
    fail(path, 'Unexpected or missing fields.');
  return v;
}
function num(
  v: unknown,
  min: number,
  max: number,
  path: string,
  integer = false,
): number {
  if (
    typeof v !== 'number' ||
    !Number.isFinite(v) ||
    v < min ||
    v > max ||
    (integer && !Number.isInteger(v))
  )
    fail(path, 'Out of bounded range.');
  return v as number;
}
function vector(v: unknown, path: string): asserts v is V2 {
  if (!Array.isArray(v) || v.length !== 2) fail(path, 'Expected XZ pair.');
  (v as number[]).forEach((n) => num(n, -100000, 100000, path));
}
function id(v: unknown, path: string) {
  if (typeof v !== 'string' || !/^[a-z][a-z0-9_./-]{0,63}$/.test(v))
    fail(path, 'Invalid semantic ID.');
}
export function validateScatter(
  value: unknown,
): asserts value is ScatterSource {
  const v = object(
    value,
    [
      'version',
      'namespace',
      'seed',
      'spacing',
      'jitter',
      'density',
      'patchScale',
      'patchiness',
      'minDistance',
      'maxInstances',
      'y',
      'regions',
      'cells',
      'exclusions',
      'prototypes',
    ],
    '',
  ) as unknown as ScatterSource;
  if (v.version !== 'landscape-distribution/1')
    fail('/version', 'Unsupported version.');
  if (
    typeof v.namespace !== 'string' ||
    !/^[a-z][a-z0-9_-]{0,30}:$/.test(v.namespace)
  )
    fail('/namespace', 'Expected semantic namespace ending in colon.');
  num(v.seed, 0, 0xffffffff, '/seed', true);
  num(v.spacing, 0.25, 1000, '/spacing');
  num(v.jitter, 0, 0.45, '/jitter');
  num(v.density, 0, 1, '/density');
  num(v.patchiness, 0, 1, '/patchiness');
  num(v.patchScale, 0.25, 10000, '/patchScale');
  num(v.minDistance, 0.1, v.spacing * 4, '/minDistance');
  num(v.maxInstances, 1, 4096, '/maxInstances', true);
  num(v.y, -1000, 1000, '/y');
  for (const field of ['regions', 'cells'] as const) {
    if (!Array.isArray(v[field]) || !v[field].length || v[field].length > 128)
      fail('/' + field, 'Expected 1–128 rectangles.');
    const ids = new Set();
    for (const a of v[field]) {
      object(a, ['id', 'min', 'max'], '/' + field);
      id(a.id, '/' + field);
      vector(a.min, '/' + field);
      vector(a.max, '/' + field);
      if (a.min.some((n: number, i: number) => n >= a.max[i]) || ids.has(a.id))
        fail('/' + field, 'Empty rectangle or duplicate ID.');
      ids.add(a.id);
    }
    // Reject overlaps instead of making region iteration order own a point.
    for (let i = 0; i < v[field].length; i++)
      for (let j = i + 1; j < v[field].length; j++) {
        const a = v[field][i],
          b = v[field][j];
        if (
          a.min.every(
            (n: number, k: number) => n < b.max[k] && a.max[k] > b.min[k],
          )
        )
          fail('/' + field, 'Overlapping rectangles.');
      }
  }
  if (!Array.isArray(v.exclusions) || v.exclusions.length > 2048)
    fail('/exclusions', 'Exclusion budget.');
  for (const e of v.exclusions) {
    if (e?.kind === 'disc') {
      object(e, ['kind', 'center', 'radius'], '/exclusions');
      vector(e.center, '/exclusions');
      num(e.radius, 0.01, 10000, '/exclusions');
    } else if (e?.kind === 'box') {
      object(e, ['kind', 'min', 'max'], '/exclusions');
      vector(e.min, '/exclusions');
      vector(e.max, '/exclusions');
      if (e.min.some((n: number, i: number) => n >= e.max[i]))
        fail('/exclusions', 'Empty box.');
    } else if (e?.kind === 'corridor') {
      object(e, ['kind', 'points', 'radius'], '/exclusions');
      num(e.radius, 0.01, 10000, '/exclusions');
      if (
        !Array.isArray(e.points) ||
        e.points.length < 2 ||
        e.points.length > 128
      )
        fail('/exclusions', 'Polyline budget.');
      e.points.forEach((p: unknown) => vector(p, '/exclusions'));
    } else fail('/exclusions', 'Unsupported exclusion.');
  }
  if (
    !Array.isArray(v.prototypes) ||
    !v.prototypes.length ||
    v.prototypes.length > 16
  )
    fail('/prototypes', 'Expected 1–16 prototypes.');
  const resources = new Set();
  for (const p of v.prototypes) {
    object(p, ['resourceId', 'weight', 'scale'], '/prototypes');
    if (
      typeof p.resourceId !== 'string' ||
      p.resourceId.length > 160 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(p.resourceId) ||
      resources.has(p.resourceId)
    )
      fail('/prototypes', 'Duplicate or invalid resource.');
    resources.add(p.resourceId);
    num(p.weight, 0.001, 1000, '/prototypes');
    vector(p.scale, '/prototypes');
    num(p.scale[0], 0.01, 100, '/prototypes');
    num(p.scale[1], p.scale[0], 100, '/prototypes');
  }
}
function random(seed: number, x: number, z: number, channel: number) {
  let n =
    (seed ^
      Math.imul(x, 374761393) ^
      Math.imul(z, 668265263) ^
      Math.imul(channel, 2246822519)) >>>
    0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function noise(seed: number, x: number, z: number) {
  const ix = Math.floor(x),
    iz = Math.floor(z),
    fx = x - ix,
    fz = z - iz,
    u = fx * fx * (3 - 2 * fx),
    v = fz * fz * (3 - 2 * fz),
    mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(
    mix(random(seed, ix, iz, 9), random(seed, ix + 1, iz, 9), u),
    mix(random(seed, ix, iz + 1, 9), random(seed, ix + 1, iz + 1, 9), u),
    v,
  );
}
function segmentDistance(p: V2, a: V2, b: V2) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    length = dx * dx + dz * dz;
  const t = length
    ? Math.max(
        0,
        Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length),
      )
    : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
const inside = (p: V2, a: { min: V2; max: V2 }) =>
  p.every((n, i) => n >= a.min[i] && n < a.max[i]);
export function excluded(p: V2, exclusions: Exclusion[]) {
  return exclusions.some((e) =>
    e.kind === 'box'
      ? inside(p, e)
      : e.kind === 'disc'
        ? Math.hypot(p[0] - e.center[0], p[1] - e.center[1]) <= e.radius
        : e.points
            .slice(1)
            .some((b, i) => segmentDistance(p, e.points[i], b) <= e.radius),
  );
}
/** Pure authoring operation. Never reads/writes scene state, files, clocks or device handles. */
export function scatterLandscape(value: unknown) {
  validateScatter(value);
  const s = value;
  const placements: {
    id: string;
    resourceId: string;
    cellId: string;
    position: [number, number, number];
    rotationY: number;
    scale: number;
  }[] = [];
  const bins = new Map<string, V2[]>(),
    prototypes = [...s.prototypes].sort((a, b) =>
      a.resourceId.localeCompare(b.resourceId),
    );
  let candidates = 0;
  const weight = prototypes.reduce((n, p) => n + p.weight, 0);
  const regions = [...s.regions].sort((a, b) => a.id.localeCompare(b.id));
  const attempts = regions.reduce(
    (n, a) =>
      n +
      (Math.ceil(a.max[0] / s.spacing) - Math.floor(a.min[0] / s.spacing) + 2) *
        (Math.ceil(a.max[1] / s.spacing) -
          Math.floor(a.min[1] / s.spacing) +
          2),
    0,
  );
  if (
    attempts > 65536 ||
    attempts *
      Math.max(
        1,
        s.exclusions.reduce(
          (n, e) => n + (e.kind === 'corridor' ? e.points.length - 1 : 1),
          0,
        ),
      ) >
      8000000
  )
    fail('/regions', 'Candidate/exclusion work budget.');
  for (const region of regions)
    for (
      let z = Math.floor(region.min[1] / s.spacing) - 1;
      z <= Math.ceil(region.max[1] / s.spacing);
      z++
    )
      for (
        let x = Math.floor(region.min[0] / s.spacing) - 1;
        x <= Math.ceil(region.max[0] / s.spacing);
        x++
      ) {
        candidates++;
        const p: V2 = [
          (x + 0.5 + (random(s.seed, x, z, 0) * 2 - 1) * s.jitter) * s.spacing,
          (z + 0.5 + (random(s.seed, x, z, 1) * 2 - 1) * s.jitter) * s.spacing,
        ];
        if (
          !inside(p, region) ||
          random(s.seed, x, z, 2) >
            s.density *
              (1 -
                s.patchiness +
                s.patchiness *
                  noise(s.seed, p[0] / s.patchScale, p[1] / s.patchScale)) ||
          excluded(p, s.exclusions)
        )
          continue;
        const bx = Math.floor(p[0] / s.minDistance),
          bz = Math.floor(p[1] / s.minDistance);
        let occupied = false;
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++)
            if (
              (bins.get(`${bx + dx},${bz + dz}`) ?? []).some(
                (q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < s.minDistance,
              )
            )
              occupied = true;
        if (occupied) continue;
        const cell = s.cells.find((c) => inside(p, c));
        if (!cell) fail('/cells', 'Selected placement has no streaming cell.');
        if (placements.length === s.maxInstances)
          fail(
            '/maxInstances',
            'Distribution exceeds explicit instance budget. Reduce density or raise the declared authoring budget.',
          );
        let pick = random(s.seed, x, z, 3) * weight;
        const prototype =
          prototypes.find((p) => (pick -= p.weight) < 0) ?? prototypes.at(-1)!;
        placements.push({
          id: `${s.namespace}vegetation/${region.id}/${x}_${z}`,
          resourceId: prototype.resourceId,
          cellId: cell.id,
          position: [p[0], s.y, p[1]],
          rotationY: random(s.seed, x, z, 4) * 360,
          scale:
            prototype.scale[0] +
            random(s.seed, x, z, 5) * (prototype.scale[1] - prototype.scale[0]),
        });
        const key = `${bx},${bz}`;
        bins.set(key, [...(bins.get(key) ?? []), p]);
      }
  return {
    version: 'landscape-distribution-result/1' as const,
    sourceHash: createHash('sha256').update(JSON.stringify(s)).digest('hex'),
    candidates,
    placements,
  };
}
