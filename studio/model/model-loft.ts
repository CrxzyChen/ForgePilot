import type { Vector3 } from '../contracts/model-geometry.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';
import { validateControlMesh, type ControlMesh } from './control-mesh.ts';
import { thickenControlSurface } from './control-mesh-thickness.ts';
import { validateControlUv, type ControlUv } from './control-mesh-uv.ts';

export interface LoftGeometry {
  kind: 'loft';
  sections: Array<{
    id: string;
    points: Array<{ id: string; position: Vector3 }>;
  }>;
  interpolation: 'linear' | 'catmull-rom';
  steps: number;
  caps: boolean;
  thickness?: number;
  profileSampling?: { interpolation: 'linear' | 'catmull-rom'; steps: number };
  uvMapping?: {
    seamPointId: string;
    scale: [number, number];
    offset: [number, number];
  };
}
const idPattern = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/;
function fail(path: string, message: string): never {
  throw new ModelDocumentError('MODEL_LOFT_INVALID', path, message);
}
function object(
  value: unknown,
  fields: string[],
  path: string,
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail(path, 'Expected an object.');
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== fields.length ||
    fields.some((key) => !Object.hasOwn(row, key))
  )
    return fail(path, 'Unexpected or missing fields.');
  return row;
}
function validId(value: unknown, path: string) {
  if (typeof value !== 'string' || value.length > 160 || !idPattern.test(value))
    fail(path, 'Expected a stable semantic ID.');
}
export function validateLoft(value: unknown): LoftGeometry {
  const fields = ['kind', 'sections', 'interpolation', 'steps', 'caps'];
  if (value && typeof value === 'object' && Object.hasOwn(value, 'thickness'))
    fields.push('thickness');
  if (value && typeof value === 'object' && Object.hasOwn(value, 'uvMapping'))
    fields.push('uvMapping');
  if (
    value &&
    typeof value === 'object' &&
    Object.hasOwn(value, 'profileSampling')
  )
    fields.push('profileSampling');
  const g = object(value, fields, '');
  if (
    Object.hasOwn(g, 'thickness') &&
    (typeof g.thickness !== 'number' ||
      !Number.isFinite(g.thickness) ||
      g.thickness <= 0 ||
      g.thickness > 1_000_000 ||
      g.caps !== false)
  )
    fail('/thickness', 'Positive thickness requires open ends (caps=false).');
  if (
    g.kind !== 'loft' ||
    !['linear', 'catmull-rom'].includes(String(g.interpolation)) ||
    typeof g.caps !== 'boolean' ||
    !Number.isInteger(g.steps) ||
    Number(g.steps) < 1 ||
    Number(g.steps) > 32
  )
    fail('', 'Invalid loft mode, cap flag or steps (1–32).');
  if (
    !Array.isArray(g.sections) ||
    g.sections.length < 2 ||
    g.sections.length > 128
  )
    fail('/sections', 'Expected 2–128 ordered sections.');
  const ids = new Set<string>();
  let correspondence: string[] | null = null;
  g.sections.forEach((value, i) => {
    const path = `/sections/${i}`,
      section = object(value, ['id', 'points'], path);
    validId(section.id, `${path}/id`);
    if (ids.has(String(section.id))) fail(path, 'Duplicate section ID.');
    ids.add(String(section.id));
    if (
      !Array.isArray(section.points) ||
      section.points.length < 3 ||
      section.points.length > 64
    )
      fail(`${path}/points`, 'Expected 3–64 closed-profile points.');
    const pointIds: string[] = [];
    section.points.forEach((value, j) => {
      const p = `${path}/points/${j}`,
        point = object(value, ['id', 'position'], p);
      validId(point.id, `${p}/id`);
      if (pointIds.includes(String(point.id)))
        fail(p, 'Duplicate point ID in section.');
      pointIds.push(String(point.id));
      if (
        !Array.isArray(point.position) ||
        point.position.length !== 3 ||
        point.position.some(
          (n) =>
            typeof n !== 'number' ||
            !Number.isFinite(n) ||
            Math.abs(n) > 1_000_000,
        )
      )
        fail(
          `${p}/position`,
          'Expected finite local XYZ coordinates within budget.',
        );
    });
    if (
      correspondence &&
      JSON.stringify(pointIds) !== JSON.stringify(correspondence)
    )
      fail(path, 'Every section must use the same ordered profile point IDs.');
    correspondence = pointIds;
  });
  const loft = value as LoftGeometry;
  if (Object.hasOwn(g, 'profileSampling')) {
    const sampling = object(
      g.profileSampling,
      ['interpolation', 'steps'],
      '/profileSampling',
    );
    if (
      !['linear', 'catmull-rom'].includes(String(sampling.interpolation)) ||
      !Number.isInteger(sampling.steps) ||
      Number(sampling.steps) < 1 ||
      Number(sampling.steps) > 16
    )
      fail(
        '/profileSampling',
        'Expected linear/catmull-rom and 1–16 samples per profile edge.',
      );
  }
  const profileCount =
    loft.sections[0].points.length * (loft.profileSampling?.steps ?? 1);
  if (loft.caps && profileCount > 64)
    fail(
      '/profileSampling',
      'Capped sampled profiles support at most 64 points.',
    );
  if (Object.hasOwn(g, 'uvMapping')) {
    const uv = object(
      g.uvMapping,
      ['seamPointId', 'scale', 'offset'],
      '/uvMapping',
    );
    if (
      !loft.sections[0].points.some((p) => p.id === uv.seamPointId) ||
      ![uv.scale, uv.offset].every(
        (v) =>
          Array.isArray(v) &&
          v.length === 2 &&
          v.every(
            (n) =>
              typeof n === 'number' &&
              Number.isFinite(n) &&
              Math.abs(n) <= 1_000_000,
          ),
      ) ||
      (uv.scale as number[]).some((n) => n === 0)
    )
      fail(
        '/uvMapping',
        'Expected existing seam point ID, nonzero UV scale and finite offset.',
      );
  }
  if (((loft.sections.length - 1) * loft.steps + 1) * profileCount > 50_000)
    fail('/steps', 'Derived loft exceeds 50,000 vertices.');
  return structuredClone(loft);
}

/** Closed profiles interpolate longitudinally; only source section/point IDs are public. */
export function buildLoftSurface(
  value: LoftGeometry,
  check: () => void = () => {},
): { mesh: ControlMesh; uv?: ControlUv } {
  const g = validateLoft(value),
    mesh: ControlMesh = {
      schemaVersion: '1.0.0',
      vertices: [],
      edges: [],
      faces: [],
    };
  const sourceCount = g.sections[0].points.length,
    profileSteps = g.profileSampling?.steps ?? 1;
  const count = sourceCount * profileSteps,
    rows = (g.sections.length - 1) * g.steps + 1;
  const profilePoint = (section: number, col: number): Vector3 => {
    const index = Math.floor(col / profileSteps),
      t = (col % profileSteps) / profileSteps;
    const points = g.sections[section].points;
    if (t === 0) return points[index].position;
    const [a, b, c, d] = [-1, 0, 1, 2].map(
      (offset) => points[(index + offset + sourceCount) % sourceCount].position,
    );
    return b.map((v, axis) =>
      g.profileSampling?.interpolation === 'catmull-rom'
        ? 0.5 *
          (2 * v +
            (-a[axis] + c[axis]) * t +
            (2 * a[axis] - 5 * v + 4 * c[axis] - d[axis]) * t * t +
            (-a[axis] + 3 * v - 3 * c[axis] + d[axis]) * t * t * t)
        : v + (c[axis] - v) * t,
    ) as Vector3;
  };
  const vertex = (row: number, col: number) => `vertex:loft-${row}-${col}`;
  const uv: ControlUv = [],
    seam = g.uvMapping
      ? g.sections[0].points.findIndex(
          (p) => p.id === g.uvMapping!.seamPointId,
        ) * profileSteps
      : 0;
  const mapped = (p: [number, number]): [number, number] =>
    p.map((n, i) => n * g.uvMapping!.scale[i] + g.uvMapping!.offset[i]) as [
      number,
      number,
    ];
  for (let row = 0; row < rows; row++) {
    check();
    const segment = Math.min(Math.floor(row / g.steps), g.sections.length - 2),
      t = (row - segment * g.steps) / g.steps;
    for (let col = 0; col < count; col++) {
      const [p0, p1, p2, p3] = [
        Math.max(0, segment - 1),
        segment,
        segment + 1,
        Math.min(g.sections.length - 1, segment + 2),
      ].map((i) => profilePoint(i, col));
      const position = p1.map((v, axis) =>
        g.interpolation === 'linear'
          ? v + (p2[axis] - v) * t
          : 0.5 *
            (2 * v +
              (-p0[axis] + p2[axis]) * t +
              (2 * p0[axis] - 5 * v + 4 * p2[axis] - p3[axis]) * t * t +
              (-p0[axis] + 3 * v - 3 * p2[axis] + p3[axis]) * t * t * t),
      ) as Vector3;
      mesh.vertices.push({ id: vertex(row, col), position });
    }
  }
  const edges = new Map<string, string>();
  const face = (
    id: string,
    vertices: string[],
    coords?: [number, number][],
  ) => {
    const ids = vertices.map((v, i) => {
      const pair = [v, vertices[(i + 1) % vertices.length]].sort(),
        key = pair.join('|');
      if (!edges.has(key)) {
        const id = `edge:loft-${edges.size}`;
        edges.set(key, id);
        mesh.edges.push({ id, vertices: pair as [string, string] });
      }
      return edges.get(key)!;
    });
    mesh.faces.push({ id, vertices, edges: ids });
    if (g.uvMapping && coords)
      uv.push({
        faceId: id,
        corners: vertices.map((vertexId, i) => ({
          vertexId,
          uv: mapped(coords[i]),
        })),
      });
  };
  for (let row = 0; row < rows - 1; row++) {
    check();
    for (let col = 0; col < count; col++) {
      const u = ((col - seam + count) % count) / count;
      face(
        `face:loft-${row}-${col}`,
        [
          vertex(row, col),
          vertex(row, (col + 1) % count),
          vertex(row + 1, (col + 1) % count),
          vertex(row + 1, col),
        ],
        [
          [u, row / (rows - 1)],
          [u + 1 / count, row / (rows - 1)],
          [u + 1 / count, (row + 1) / (rows - 1)],
          [u, (row + 1) / (rows - 1)],
        ],
      );
    }
  }
  if (g.caps) {
    const capUv = (col: number): [number, number] => [
      0.5 + 0.5 * Math.cos((2 * Math.PI * (col - seam)) / count),
      0.5 + 0.5 * Math.sin((2 * Math.PI * (col - seam)) / count),
    ];
    face(
      'face:loft-start',
      Array.from({ length: count }, (_, i) => vertex(0, count - 1 - i)),
      Array.from({ length: count }, (_, i) => capUv(count - 1 - i)),
    );
    face(
      'face:loft-end',
      Array.from({ length: count }, (_, i) => vertex(rows - 1, i)),
      Array.from({ length: count }, (_, i) => capUv(i)),
    );
  }
  const validated = validateControlMesh(mesh);
  const mappedUv = g.uvMapping ? validateControlUv(validated, uv) : undefined;
  return g.thickness === undefined
    ? { mesh: validated, ...(mappedUv ? { uv: mappedUv } : {}) }
    : thickenControlSurface(validated, g.thickness, check, mappedUv);
}
export function buildLoftControlMesh(
  value: LoftGeometry,
  check: () => void = () => {},
): ControlMesh {
  return buildLoftSurface(value, check).mesh;
}

export function defaultLoft(): LoftGeometry {
  const ids = ['point:front', 'point:right', 'point:back', 'point:left'];
  return {
    kind: 'loft',
    interpolation: 'catmull-rom',
    steps: 4,
    caps: true,
    sections: [
      {
        id: 'section:root',
        points: ids.map((id, i) => ({
          id,
          position: (
            [
              [0, 0, 0.1],
              [0.1, 0, 0],
              [0, 0, -0.1],
              [-0.1, 0, 0],
            ] as Vector3[]
          )[i],
        })),
      },
      {
        id: 'section:middle',
        points: ids.map((id, i) => ({
          id,
          position: (
            [
              [0.1, 0.4, 0.08],
              [0.18, 0.4, 0],
              [0.1, 0.4, -0.08],
              [0.02, 0.4, 0],
            ] as Vector3[]
          )[i],
        })),
      },
      {
        id: 'section:tip',
        points: ids.map((id, i) => ({
          id,
          position: (
            [
              [0.25, 0.8, 0.015],
              [0.265, 0.8, 0],
              [0.25, 0.8, -0.015],
              [0.235, 0.8, 0],
            ] as Vector3[]
          )[i],
        })),
      },
    ],
  };
}
