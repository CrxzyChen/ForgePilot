import type { Vector3 } from '../contracts/model-geometry.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';

/** Authoring identities, never renderer offsets. Face loops reference explicit edges. */
export type ControlMesh = {
  schemaVersion: '1.0.0';
  vertices: Array<{ id: string; position: Vector3 }>;
  edges: Array<{ id: string; vertices: [string, string] }>;
  faces: Array<{ id: string; vertices: string[]; edges: string[] }>;
};

export const CONTROL_MESH_LIMITS = Object.freeze({
  vertices: 50_000,
  edges: 100_000,
  faces: 50_000,
  corners: 200_000,
  faceCorners: 64,
  magnitude: 1_000_000,
  sourceBytes: 16_000_000,
});

function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(`CONTROL_MESH_${code}`, path, message);
}
function record(
  value: unknown,
  path: string,
  keys: string[],
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('SHAPE', path, 'Expected an object.');
  const result = value as Record<string, unknown>;
  for (const key of keys)
    if (!Object.hasOwn(result, key))
      fail('REQUIRED', `${path}/${key}`, 'Missing field.');
  for (const key of Object.keys(result))
    if (!keys.includes(key)) fail('FIELD', `${path}/${key}`, 'Unknown field.');
  return result;
}
function list(
  value: unknown,
  path: string,
  min: number,
  max: number,
): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max)
    fail('BUDGET', path, `Expected ${min}–${max} entries.`);
  return value as unknown[];
}
function identity(value: unknown, path: string): string {
  if (
    typeof value !== 'string' ||
    value.length > 160 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(value)
  )
    fail('ID', path, 'Expected a stable semantic ID.');
  return value as string;
}
const pair = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);

/** Structural topology validation. Does not claim surface quality or self-intersection tests. */
export function validateControlMesh(value: unknown): ControlMesh {
  const root = record(value, '', [
    'schemaVersion',
    'vertices',
    'edges',
    'faces',
  ]);
  if (root.schemaVersion !== '1.0.0')
    fail('VERSION', '/schemaVersion', 'Unsupported control mesh version.');
  const ids = new Set<string>();
  const register = (value: unknown, path: string) => {
    const id = identity(value, path);
    if (ids.has(id)) fail('DUPLICATE_ID', path, `Duplicate identity ${id}.`);
    ids.add(id);
    return id;
  };
  const vertices = list(
    root.vertices,
    '/vertices',
    3,
    CONTROL_MESH_LIMITS.vertices,
  ).map((value, index) => {
    const path = `/vertices/${index}`;
    const v = record(value, path, ['id', 'position']);
    const id = register(v.id, `${path}/id`);
    const position = list(v.position, `${path}/position`, 3, 3).map(
      (n, axis) => {
        if (
          typeof n !== 'number' ||
          !Number.isFinite(n) ||
          Math.abs(n) > CONTROL_MESH_LIMITS.magnitude
        )
          fail(
            'NUMBER',
            `${path}/position/${axis}`,
            'Coordinate is non-finite or out of range.',
          );
        return n as number;
      },
    ) as Vector3;
    return { id, position };
  });
  const vertexIds = new Set(vertices.map((v) => v.id));
  const pairs = new Set<string>();
  const edges = list(root.edges, '/edges', 3, CONTROL_MESH_LIMITS.edges).map(
    (value, index) => {
      const path = `/edges/${index}`;
      const e = record(value, path, ['id', 'vertices']);
      const id = register(e.id, `${path}/id`);
      const ends = list(e.vertices, `${path}/vertices`, 2, 2).map((v, i) =>
        identity(v, `${path}/vertices/${i}`),
      ) as [string, string];
      if (ends.some((v) => !vertexIds.has(v)))
        fail('REFERENCE', path, 'Edge references a missing vertex.');
      if (ends[0] === ends[1])
        fail('DEGENERATE', path, 'An edge needs two distinct vertices.');
      const key = pair(...ends);
      if (pairs.has(key))
        fail('DUPLICATE_EDGE', path, 'Duplicate edge endpoints.');
      pairs.add(key);
      return { id, vertices: ends };
    },
  );
  const edgeMap = new Map(edges.map((e) => [e.id, e]));
  const uses = new Map<
    string,
    Array<{ from: string; to: string; face: string }>
  >();
  const usedVertices = new Set<string>();
  let corners = 0;
  const faces = list(root.faces, '/faces', 1, CONTROL_MESH_LIMITS.faces).map(
    (value, index) => {
      const path = `/faces/${index}`;
      const f = record(value, path, ['id', 'vertices', 'edges']);
      const id = register(f.id, `${path}/id`);
      const loop = list(
        f.vertices,
        `${path}/vertices`,
        3,
        CONTROL_MESH_LIMITS.faceCorners,
      ).map((v, i) => identity(v, `${path}/vertices/${i}`));
      const loopEdges = list(
        f.edges,
        `${path}/edges`,
        loop.length,
        loop.length,
      ).map((e, i) => identity(e, `${path}/edges/${i}`));
      corners += loop.length;
      if (corners > CONTROL_MESH_LIMITS.corners)
        fail('BUDGET', path, 'Total corner budget exceeded.');
      if (new Set(loop).size !== loop.length)
        fail('DEGENERATE', path, 'Face repeats a vertex.');
      loop.forEach((from, i) => {
        const to = loop[(i + 1) % loop.length];
        const edge = edgeMap.get(loopEdges[i]);
        if (!vertexIds.has(from) || !edge)
          fail('REFERENCE', path, 'Face references missing topology.');
        if (pair(...edge.vertices) !== pair(from, to))
          fail(
            'LOOP',
            path,
            'Face edge does not connect consecutive vertices.',
          );
        const adjacent = uses.get(edge.id) ?? [];
        if (adjacent.length === 2)
          fail('NON_MANIFOLD', path, 'More than two faces share an edge.');
        if (adjacent.some((use) => use.from === from))
          fail(
            'WINDING',
            path,
            'Adjacent faces traverse a shared edge in the same direction.',
          );
        adjacent.push({ from, to, face: id });
        uses.set(edge.id, adjacent);
        usedVertices.add(from);
      });
      return { id, vertices: loop, edges: loopEdges };
    },
  );
  for (const edge of edges)
    if (!uses.has(edge.id))
      fail('LOOSE_EDGE', '/edges', `Unreferenced edge ${edge.id}.`);
  for (const vertex of vertices)
    if (!usedVertices.has(vertex.id))
      fail('LOOSE_VERTEX', '/vertices', `Unreferenced vertex ${vertex.id}.`);
  // Edge-manifold alone permits two disconnected sheets touching at one vertex.
  // A manifold vertex has one connected face fan and either zero or two boundary edges.
  const fans = new Map<string, Map<string, Set<string>>>();
  const boundaries = new Map<string, number>();
  for (const face of faces)
    for (const vertex of face.vertices) {
      const fan = fans.get(vertex) ?? new Map<string, Set<string>>();
      fan.set(face.id, new Set());
      fans.set(vertex, fan);
    }
  for (const edge of edges) {
    const adjacent = uses.get(edge.id)!;
    for (const vertex of edge.vertices) {
      if (adjacent.length === 1)
        boundaries.set(vertex, (boundaries.get(vertex) ?? 0) + 1);
      else {
        const fan = fans.get(vertex)!;
        fan.get(adjacent[0].face)!.add(adjacent[1].face);
        fan.get(adjacent[1].face)!.add(adjacent[0].face);
      }
    }
  }
  for (const [vertex, fan] of fans) {
    const boundary = boundaries.get(vertex) ?? 0;
    if (boundary !== 0 && boundary !== 2)
      fail('VERTEX_FAN', '/vertices', `Non-manifold boundary at ${vertex}.`);
    const visited = new Set<string>();
    const pending = [fan.keys().next().value!];
    while (pending.length) {
      const face = pending.pop()!;
      if (visited.has(face)) continue;
      visited.add(face);
      for (const neighbor of fan.get(face)!)
        if (!visited.has(neighbor)) pending.push(neighbor);
    }
    if (visited.size !== fan.size)
      fail('VERTEX_FAN', '/vertices', `Disconnected face fans at ${vertex}.`);
  }
  return { schemaVersion: '1.0.0', vertices, edges, faces };
}

export function parseControlMesh(source: string): ControlMesh {
  if (
    source.length > CONTROL_MESH_LIMITS.sourceBytes ||
    new TextEncoder().encode(source).length > CONTROL_MESH_LIMITS.sourceBytes
  )
    fail('BUDGET', '', 'Control mesh source is too large.');
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    fail('JSON', '', 'Invalid JSON.');
  }
  return validateControlMesh(value);
}

/** Stable serialization keeps semantic identity independent from storage ordering. */
export function serializeControlMesh(value: ControlMesh): string {
  const mesh = validateControlMesh(value);
  const byId = (a: { id: string }, b: { id: string }) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  return JSON.stringify({
    ...mesh,
    vertices: mesh.vertices.sort(byId),
    edges: mesh.edges.sort(byId),
    faces: mesh.faces.sort(byId),
  });
}
