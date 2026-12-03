import type { Vector3 } from '../contracts/model-geometry.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';
import { buildLoftSurface, type LoftGeometry } from './model-loft.ts';

/** Editable source: path, local profile, taper and roll; generated stations are disposable. */
export interface SweepGeometry {
  kind: 'sweep';
  path: Array<{
    id: string;
    position: Vector3;
    scale: [number, number];
    roll: number;
  }>;
  profile: Array<{ id: string; position: [number, number] }>;
  up: Vector3;
  interpolation: 'linear' | 'catmull-rom';
  steps: number;
  caps: boolean;
  thickness?: number;
  uvMapping?: LoftGeometry['uvMapping'];
}

function fail(path: string, message: string): never {
  throw new ModelDocumentError('MODEL_SWEEP_INVALID', path, message);
}
const dot = (a: Vector3, b: Vector3) => a.reduce((s, n, i) => s + n * b[i], 0);
const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const sub = (a: Vector3, b: Vector3) => a.map((n, i) => n - b[i]) as Vector3;
function unit(v: Vector3, path: string): Vector3 {
  const length = Math.hypot(...v);
  if (length < 1e-9)
    fail(path, 'Coincident path samples, cusp or degenerate frame.');
  return v.map((n) => n / length) as Vector3;
}
function record(
  value: unknown,
  keys: string[],
  optional: string[],
  path: string,
) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail(path, 'Expected object.');
  const r = value as Record<string, unknown>;
  if (
    keys.some((k) => !Object.hasOwn(r, k)) ||
    Object.keys(r).some((k) => !keys.includes(k) && !optional.includes(k))
  )
    fail(path, 'Missing or unknown fields.');
  return r;
}
function vector(value: unknown, size: number, path: string): number[] {
  if (
    !Array.isArray(value) ||
    value.length !== size ||
    value.some(
      (n) => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e6,
    )
  )
    fail(path, 'Expected bounded finite coordinates.');
  return value as number[];
}
function identity(value: unknown, used: Set<string>, path: string) {
  if (
    typeof value !== 'string' ||
    value.length > 160 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(value) ||
    used.has(value)
  )
    fail(path, 'Expected unique stable semantic ID.');
  used.add(value as string);
}
export function validateSweep(value: unknown): SweepGeometry {
  const r = record(
    value,
    ['kind', 'path', 'profile', 'up', 'interpolation', 'steps', 'caps'],
    ['thickness', 'uvMapping'],
    '',
  );
  if (
    r.kind !== 'sweep' ||
    !['linear', 'catmull-rom'].includes(String(r.interpolation)) ||
    typeof r.caps !== 'boolean' ||
    !Number.isInteger(r.steps) ||
    Number(r.steps) < 1 ||
    Number(r.steps) > 16
  )
    fail('', 'Invalid sweep mode, cap flag or steps (1–16).');
  if (!Array.isArray(r.path) || r.path.length < 2 || r.path.length > 128)
    fail('/path', 'Expected 2–128 path nodes.');
  if ((r.path.length - 1) * Number(r.steps) + 1 > 128)
    fail(
      '/steps',
      'Sweep exceeds 128 sampled stations; reduce path nodes or samples.',
    );
  if (
    !Array.isArray(r.profile) ||
    r.profile.length < 3 ||
    r.profile.length > 64
  )
    fail('/profile', 'Expected 3–64 ordered closed-profile points.');
  const nodes = new Set<string>(),
    points = new Set<string>();
  r.path.forEach((value, i) => {
    const p = `/path/${i}`,
      node = record(value, ['id', 'position', 'scale', 'roll'], [], p);
    identity(node.id, nodes, `${p}/id`);
    vector(node.position, 3, `${p}/position`);
    if (vector(node.scale, 2, `${p}/scale`).some((n) => n <= 0))
      fail(`${p}/scale`, 'Scale must be positive.');
    if (
      typeof node.roll !== 'number' ||
      !Number.isFinite(node.roll) ||
      Math.abs(node.roll) > Math.PI * 100
    )
      fail(`${p}/roll`, 'Roll must be finite radians within 100 pi.');
  });
  r.profile.forEach((value, i) => {
    const p = `/profile/${i}`,
      point = record(value, ['id', 'position'], [], p);
    identity(point.id, points, `${p}/id`);
    vector(point.position, 2, `${p}/position`);
  });
  unit(vector(r.up, 3, '/up') as Vector3, '/up');
  if (
    Object.hasOwn(r, 'thickness') &&
    (typeof r.thickness !== 'number' ||
      !Number.isFinite(r.thickness) ||
      r.thickness <= 0 ||
      r.thickness > 1e6 ||
      r.caps !== false)
  )
    fail('/thickness', 'Positive thickness requires caps=false.');
  if (Object.hasOwn(r, 'uvMapping')) {
    const uv = record(
      r.uvMapping,
      ['seamPointId', 'scale', 'offset'],
      [],
      '/uvMapping',
    );
    if (
      !points.has(String(uv.seamPointId)) ||
      vector(uv.scale, 2, '/uvMapping/scale').some((n) => n === 0)
    )
      fail('/uvMapping', 'Expected profile seam ID and nonzero UV scale.');
    vector(uv.offset, 2, '/uvMapping/offset');
  }
  const g = value as SweepGeometry;
  // Polygon winding follows the transported U/V plane. Reject an ambiguous or
  // self-crossing profile rather than silently generating inverted material.
  const area = g.profile.reduce((sum, p, i) => {
    const q = g.profile[(i + 1) % g.profile.length];
    return sum + p.position[0] * q.position[1] - q.position[0] * p.position[1];
  }, 0);
  if (area <= 1e-12)
    fail(
      '/profile',
      'Profile must have positive area and counterclockwise winding.',
    );
  const orient = (a: number[], b: number[], c: number[]) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const on = (a: number[], b: number[], c: number[]) =>
    Math.abs(orient(a, b, c)) < 1e-12 &&
    c.every(
      (v, axis) =>
        v >= Math.min(a[axis], b[axis]) - 1e-12 &&
        v <= Math.max(a[axis], b[axis]) + 1e-12,
    );
  for (let i = 0; i < g.profile.length; i++) {
    const a = g.profile[i].position,
      b = g.profile[(i + 1) % g.profile.length].position;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9)
      fail('/profile', 'Repeated adjacent profile points.');
    for (let j = i + 2; j < g.profile.length; j++) {
      if (i === 0 && j === g.profile.length - 1) continue;
      const c = g.profile[j].position,
        d = g.profile[(j + 1) % g.profile.length].position;
      if (
        (orient(a, b, c) * orient(a, b, d) < 0 &&
          orient(c, d, a) * orient(c, d, b) < 0) ||
        on(a, b, c) ||
        on(a, b, d) ||
        on(c, d, a) ||
        on(c, d, b)
      )
        fail('/profile', 'Self-intersecting or touching profile edges.');
    }
  }
  for (let i = 1; i < g.path.length; i++)
    unit(sub(g.path[i].position, g.path[i - 1].position), `/path/${i}`);
  return structuredClone(g);
}

/** Internal frames/stations are not public control identities. */
export function sweepStations(
  value: SweepGeometry,
  check: () => void = () => {},
): LoftGeometry {
  const g = validateSweep(value);
  const samples: Array<{
    position: Vector3;
    scale: [number, number];
    roll: number;
  }> = [];
  for (let row = 0; row <= (g.path.length - 1) * g.steps; row++) {
    check();
    const segment = Math.min(Math.floor(row / g.steps), g.path.length - 2),
      t = (row - segment * g.steps) / g.steps;
    const [a, b, c, d] = [
      Math.max(0, segment - 1),
      segment,
      segment + 1,
      Math.min(g.path.length - 1, segment + 2),
    ].map((i) => g.path[i]);
    const position = b.position.map((n, axis) =>
      g.interpolation === 'linear'
        ? n + (c.position[axis] - n) * t
        : 0.5 *
          (2 * n +
            (-a.position[axis] + c.position[axis]) * t +
            (2 * a.position[axis] -
              5 * n +
              4 * c.position[axis] -
              d.position[axis]) *
              t *
              t +
            (-a.position[axis] +
              3 * n -
              3 * c.position[axis] +
              d.position[axis]) *
              t *
              t *
              t),
    ) as Vector3;
    samples.push({
      position,
      scale: b.scale.map((n, i) => n + (c.scale[i] - n) * t) as [
        number,
        number,
      ],
      roll: b.roll + (c.roll - b.roll) * t,
    });
  }
  const tangents = samples.map((sample, i) => {
    if (i === 0)
      return unit(sub(samples[1].position, sample.position), '/path/start');
    if (i === samples.length - 1)
      return unit(sub(sample.position, samples[i - 1].position), '/path/end');
    const before = unit(sub(sample.position, samples[i - 1].position), '/path'),
      after = unit(sub(samples[i + 1].position, sample.position), '/path');
    return unit(
      before.map((n, axis) => n + after[axis]) as Vector3,
      '/path/cusp',
    );
  });
  const up = unit(g.up, '/up');
  let u = unit(
    up.map((n, i) => n - dot(up, tangents[0]) * tangents[0][i]) as Vector3,
    '/up (parallel to initial path)',
  );
  const sections = samples.map((sample, i) => {
    check();
    const tangent = tangents[i];
    if (i > 0) {
      const axis = cross(tangents[i - 1], tangent),
        cosine = dot(tangents[i - 1], tangent);
      if (cosine < -1 + 1e-8)
        fail('/path', 'A reversing path has no unique transported frame.');
      const first = cross(axis, u),
        second = cross(axis, first);
      u = unit(
        u.map((n, j) => n + first[j] + second[j] / (1 + cosine)) as Vector3,
        '/frame',
      );
    }
    const v = cross(tangent, u),
      cos = Math.cos(sample.roll),
      sin = Math.sin(sample.roll);
    return {
      id: `section:sweep-${i}`,
      points: g.profile.map((point) => {
        const x = point.position[0] * sample.scale[0],
          y = point.position[1] * sample.scale[1];
        const rx = x * cos - y * sin,
          ry = x * sin + y * cos;
        return {
          id: point.id,
          position: sample.position.map(
            (n, j) => n + rx * u[j] + ry * v[j],
          ) as Vector3,
        };
      }),
    };
  });
  return {
    kind: 'loft',
    sections,
    interpolation: 'linear',
    steps: 1,
    caps: g.caps,
    ...(g.thickness === undefined ? {} : { thickness: g.thickness }),
    ...(g.uvMapping ? { uvMapping: g.uvMapping } : {}),
  };
}

export function buildSweepSurface(
  value: SweepGeometry,
  check: () => void = () => {},
) {
  return buildLoftSurface(sweepStations(value, check), check);
}

export function defaultSweep(): SweepGeometry {
  return {
    kind: 'sweep',
    up: [1, 0, 0],
    interpolation: 'catmull-rom',
    steps: 4,
    caps: true,
    path: [
      { id: 'path:start', position: [0, 0, 0], scale: [1, 1], roll: 0 },
      { id: 'path:bend', position: [0, 0.4, 0], scale: [0.8, 0.8], roll: 0 },
      { id: 'path:end', position: [0, 0.65, 0.3], scale: [0.5, 0.5], roll: 0 },
    ],
    profile: Array.from({ length: 8 }, (_, i) => ({
      id: `profile:corner-${i}`,
      position: [
        0.06 * Math.cos((i * Math.PI) / 4),
        0.06 * Math.sin((i * Math.PI) / 4),
      ] as [number, number],
    })),
  };
}
