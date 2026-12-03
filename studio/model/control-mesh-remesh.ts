import type { Vector3 } from '../contracts/model-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import type { Geometry } from './model-types.ts';
import { controlFrameMeshHash } from './control-mesh-frames.ts';
import { modelContentHash } from './model-content-hash.ts';

export type RemeshGeometry = Extract<Geometry, { kind: 'controlMesh' }>;
type Face = RemeshGeometry['mesh']['faces'][number];
type Ends = [string, string];
type Flip = { before: Ends; after: Ends };
const key = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a);
const sub = (a: Vector3, b: Vector3): Vector3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const dot = (a: Vector3, b: Vector3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function triangle(a: Vector3, b: Vector3, c: Vector3) {
  const u = sub(b, a),
    v = sub(c, a),
    w = sub(c, b);
  const n: Vector3 = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const area = Math.hypot(...n);
  return {
    normal: n.map((x) => x / area) as Vector3,
    quality: (2 * Math.sqrt(3) * area) / (dot(u, u) + dot(v, v) + dot(w, w)),
  };
}
function cornerTransfer<T extends { vertexId: string }>(
  left: T[],
  right: T[],
  shared: Ends,
) {
  const corners = new Map(left.map((c) => [c.vertexId, c]));
  for (const corner of right) {
    const other = corners.get(corner.vertexId);
    if (
      shared.includes(corner.vertexId) &&
      (!other || JSON.stringify(other) !== JSON.stringify(corner))
    )
      return null;
    corners.set(corner.vertexId, corner);
  }
  return corners;
}
function invalid(path: string, message: string): never {
  throw new ModelDocumentError('MODEL_REMESH_INVALID', path, message);
}

/** One deterministic sweep of non-overlapping edge flips on an authored triangle patch.
 * Vertex identities are invariant, including externally bound skin weights and shapes. */
export function remeshControlPatch(
  geometry: RemeshGeometry,
  faceIds: unknown,
  guides: unknown,
) {
  const { mesh } = geometry;
  const byFace = new Map(mesh.faces.map((f) => [f.id, f]));
  if (
    !Array.isArray(faceIds) ||
    !faceIds.length ||
    faceIds.length > mesh.faces.length ||
    new Set(faceIds).size !== faceIds.length ||
    faceIds.some(
      (id) => typeof id !== 'string' || byFace.get(id)?.vertices.length !== 3,
    )
  )
    invalid('/faceIds', '请选择已有的三角面。');
  if (!Array.isArray(guides) || guides.length < 1 || guides.length > 2)
    invalid('/guides', '需要一至两条曲面引导线。');
  const segments: { start: Vector3; direction: Vector3; length: number }[] = [];
  for (const guide of guides) {
    if (
      !Array.isArray(guide) ||
      guide.length < 2 ||
      guide.length > 64 ||
      guide.some(
        (p) =>
          !Array.isArray(p) ||
          p.length !== 3 ||
          p.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e6),
      )
    )
      invalid('/guides', '每条线需要 2 至 64 个有效的局部坐标。');
    const count = segments.length;
    for (let i = 1; i < guide.length; i++) {
      const dir = sub(guide[i], guide[i - 1]),
        length = Math.hypot(...dir);
      if (length > 0)
        segments.push({
          start: guide[i - 1],
          direction: dir.map((x) => x / length) as Vector3,
          length,
        });
    }
    if (segments.length === count) invalid('/guides', '引导线长度为零。');
  }
  const facesByEdge = new Map<string, Face[]>(),
    edgeByEnds = new Map(mesh.edges.map((e) => [key(...e.vertices), e.id]));
  for (const id of faceIds)
    for (const edge of byFace.get(id)!.edges) {
      const uses = facesByEdge.get(edge);
      if (uses) uses.push(byFace.get(id)!);
      else facesByEdge.set(edge, [byFace.get(id)!]);
    }
  const points = new Map(mesh.vertices.map((v) => [v.id, v.position]));
  const sharp = new Set(geometry.creaseEdges);
  const uvs = new Map(geometry.uv?.map((row) => [row.faceId, row.corners]));
  const frames = new Map(
    geometry.frames?.faces.map((row) => [row.faceId, row.corners]),
  );
  const candidates: {
    gain: number;
    edgeId: string;
    faces: [Face, Face];
    loops: [string[], string[]];
    flip: Flip;
  }[] = [];
  for (const [edgeId, pair] of facesByEdge) {
    if (pair.length !== 2 || sharp.has(edgeId)) continue;
    const [left, right] = pair[0].id < pair[1].id ? pair : [pair[1], pair[0]];
    const li = left.edges.indexOf(edgeId),
      ri = right.edges.indexOf(edgeId);
    const a = left.vertices[li],
      b = left.vertices[(li + 1) % 3],
      c = left.vertices[(li + 2) % 3],
      d = right.vertices[(ri + 2) % 3];
    if (
      right.vertices[ri] !== b ||
      right.vertices[(ri + 1) % 3] !== a ||
      c === d ||
      edgeByEnds.has(key(c, d))
    )
      continue;
    const [A, B, C, D] = [a, b, c, d].map((id) => points.get(id)!);
    const t0 = triangle(A, B, C),
      t1 = triangle(B, A, D),
      u0 = triangle(C, A, D),
      u1 = triangle(C, D, B);
    const quality = Math.min(u0.quality, u1.quality),
      oldQuality = Math.min(t0.quality, t1.quality);
    if (
      !(quality >= Math.max(0.08, 0.7 * oldQuality)) ||
      ![
        dot(t0.normal, t1.normal),
        dot(u0.normal, u1.normal),
        dot(t0.normal, u0.normal),
        dot(t0.normal, u1.normal),
      ].every((x) => x > 0.92)
    )
      continue;
    const before: Ends = [a, b],
      after: Ends = [c, d];
    if (
      geometry.frames &&
      !cornerTransfer(frames.get(left.id)!, frames.get(right.id)!, before)
    )
      continue;
    if (geometry.uv) {
      const uv = cornerTransfer(uvs.get(left.id)!, uvs.get(right.id)!, before);
      if (!uv) continue;
      const area = (i: string, j: string, k: string) => {
        const [p, q, r] = [i, j, k].map((id) => uv.get(id)!.uv);
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      };
      const sign = Math.sign(area(a, b, c));
      if (
        ![area(b, a, d), area(c, a, d), area(c, d, b)].every(
          (x) => x * sign > 0,
        )
      )
        continue;
    }
    const center = A.map((x, i) => (x + B[i] + C[i] + D[i]) * 0.25) as Vector3;
    let nearest = Infinity,
      tangent = segments[0].direction;
    for (const s of segments) {
      const v = sub(center, s.start),
        t = Math.max(0, Math.min(s.length, dot(v, s.direction)));
      const delta = v.map((x, i) => x - t * s.direction[i]) as Vector3;
      const distance = dot(delta, delta);
      if (distance < nearest) {
        nearest = distance;
        tangent = s.direction;
      }
    }
    const align = (v: Vector3) => Math.abs(dot(v, tangent)) / Math.hypot(...v);
    const gain =
      align(sub(C, D)) - align(sub(A, B)) + 0.3 * (quality - oldQuality);
    if (gain > 0.075)
      candidates.push({
        gain,
        edgeId,
        faces: [left, right],
        loops: [
          [c, a, d],
          [c, d, b],
        ],
        flip: { before, after },
      });
  }
  const changes = new Map<string, Face>(),
    replacements = new Map<string, { id: string; vertices: Ends }>(),
    flips: Flip[] = [];
  const ids = new Set([
    ...byFace.keys(),
    ...points.keys(),
    ...mesh.edges.map((e) => e.id),
  ]);
  for (const op of candidates.sort(
    (a, b) => b.gain - a.gain || (a.edgeId < b.edgeId ? -1 : 1),
  )) {
    const [left, right] = op.faces,
      diagonal = key(...op.flip.after);
    if (
      changes.has(left.id) ||
      changes.has(right.id) ||
      edgeByEnds.has(diagonal)
    )
      continue;
    const base = 'edge:remesh-' + modelContentHash(diagonal).slice(0, 24);
    let id = base,
      suffix = 0;
    while (ids.has(id)) id = base + '-' + ++suffix;
    ids.add(id);
    edgeByEnds.set(diagonal, id);
    replacements.set(op.edgeId, { id, vertices: op.flip.after });
    const uv =
      geometry.uv &&
      cornerTransfer(uvs.get(left.id)!, uvs.get(right.id)!, op.flip.before);
    const frame =
      geometry.frames &&
      cornerTransfer(
        frames.get(left.id)!,
        frames.get(right.id)!,
        op.flip.before,
      );
    op.loops.forEach((vertices, i) => {
      const faceId = op.faces[i].id;
      changes.set(faceId, {
        id: faceId,
        vertices,
        edges: vertices.map((v, j) =>
          edgeByEnds.get(key(v, vertices[(j + 1) % 3]))!,
        ),
      });
      if (uv)
        uvs.set(
          faceId,
          vertices.map((v) => uv.get(v)!),
        );
      if (frame)
        frames.set(
          faceId,
          vertices.map((v) => frame.get(v)!),
        );
    });
    flips.push(op.flip);
  }
  if (!flips.length) return { geometry, flips };
  const nextMesh = {
    ...mesh,
    edges: mesh.edges.map((e) => replacements.get(e.id) ?? e),
    faces: mesh.faces.map((f) => changes.get(f.id) ?? f),
  };
  const result: RemeshGeometry = { ...geometry, mesh: nextMesh };
  if (geometry.uv)
    result.uv = geometry.uv.map((row) =>
      changes.has(row.faceId) ? { ...row, corners: uvs.get(row.faceId)! } : row,
    );
  if (geometry.frames)
    result.frames = {
      ...geometry.frames,
      meshHash: controlFrameMeshHash(nextMesh),
      faces: geometry.frames.faces.map((row) =>
        changes.has(row.faceId)
          ? { ...row, corners: frames.get(row.faceId)! }
          : row,
      ),
    };
  return { geometry: result, flips };
}
