import type { ControlMesh } from './control-mesh.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import type { ExtrudeCorner } from './control-mesh-operations.ts';
export type ControlUv = Array<{
  faceId: string;
  corners: Array<{ vertexId: string; uv: [number, number] }>;
}>;
/** Selected face corners only; selecting part of an island intentionally creates a seam. */
export function transformControlUv(
  mesh: ControlMesh,
  uv: ControlUv,
  faceIds: unknown,
  pivot: unknown,
  scale: unknown,
  offset: unknown,
  degrees: unknown,
): ControlUv {
  const fail = (): never => {
    throw new ModelDocumentError(
      'MODEL_UV_TRANSFORM_INVALID',
      '/uv',
      'Expected unique existing face IDs, finite UV transform and nonzero scale.',
    );
  };
  const faces = new Set(mesh.faces.map((f) => f.id));
  if (
    !Array.isArray(faceIds) ||
    !faceIds.length ||
    faceIds.length > faces.size ||
    new Set(faceIds).size !== faceIds.length ||
    faceIds.some((id) => typeof id !== 'string' || !faces.has(id))
  )
    fail();
  for (const value of [pivot, scale, offset])
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      value.some(
        (n) =>
          typeof n !== 'number' ||
          !Number.isFinite(n) ||
          Math.abs(n) > 1_000_000,
      )
    )
      fail();
  if (
    (scale as number[]).some((n) => n === 0) ||
    typeof degrees !== 'number' ||
    !Number.isFinite(degrees) ||
    Math.abs(degrees) > 360_000
  )
    fail();
  const result = validateControlUv(mesh, uv),
    selected = new Set(faceIds as string[]),
    p = pivot as number[],
    s = scale as number[],
    t = offset as number[],
    r = ((degrees as number) * Math.PI) / 180,
    c = Math.cos(r),
    sin = Math.sin(r);
  for (const face of result)
    if (selected.has(face.faceId))
      for (const corner of face.corners) {
        const x = (corner.uv[0] - p[0]) * s[0],
          y = (corner.uv[1] - p[1]) * s[1];
        corner.uv = [
          x * c - y * sin + p[0] + t[0],
          x * sin + y * c + p[1] + t[1],
        ];
      }
  return validateControlUv(mesh, result);
}
export function splitControlUv(
  mesh: ControlMesh,
  uv: ControlUv,
  edgeId: string,
  vertexId: string,
  fraction: number,
): ControlUv {
  const result = validateControlUv(mesh, uv),
    edge = mesh.edges.find((e) => e.id === edgeId)!;
  const affected = new Set(
    mesh.faces.filter((f) => f.edges.includes(edgeId)).map((f) => f.id),
  );
  for (const face of result)
    if (affected.has(face.faceId)) {
      const a = face.corners.find((c) => c.vertexId === edge.vertices[0])!.uv,
        b = face.corners.find((c) => c.vertexId === edge.vertices[1])!.uv;
      face.corners.push({
        vertexId,
        uv: [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction],
      });
    }
  return result;
}
/** Preserve cap UV; side walls receive a local-distance strip, one unit per local meter. */
export function extrudeControlUv(
  mesh: ControlMesh,
  uv: ControlUv,
  faceId: string,
  corners: ExtrudeCorner[],
  offset: number[],
): ControlUv {
  const result = validateControlUv(mesh, uv),
    face = mesh.faces.find((f) => f.id === faceId)!,
    bySource = new Map(corners.map((c) => [c.sourceVertexId, c]));
  const cap = result.find((f) => f.faceId === faceId)!;
  cap.corners = cap.corners.map((c) => ({
    ...c,
    vertexId: bySource.get(c.vertexId)!.vertexId,
  }));
  const positions = new Map(mesh.vertices.map((v) => [v.id, v.position]));
  let u = 0;
  const height = Math.hypot(...offset);
  face.vertices.forEach((id, i) => {
    const next = face.vertices[(i + 1) % face.vertices.length],
      a = positions.get(id)!,
      b = positions.get(next)!;
    const end = u + Math.hypot(...a.map((n, axis) => b[axis] - n));
    result.push({
      faceId: bySource.get(id)!.sideFaceId,
      corners: [
        { vertexId: id, uv: [u, 0] },
        { vertexId: next, uv: [end, 0] },
        { vertexId: bySource.get(next)!.vertexId, uv: [end, height] },
        { vertexId: bySource.get(id)!.vertexId, uv: [u, height] },
      ],
    });
    u = end;
  });
  return result;
}
/** Explicit planar projection; overlaps are intentional, not an automatic unwrap. */
export function projectControlUv(
  mesh: ControlMesh,
  axes: unknown,
  scale: unknown,
  offset: unknown,
): ControlUv {
  if (
    typeof axes !== 'string' ||
    !['xy', 'xz', 'yz'].includes(axes) ||
    ![scale, offset].every(
      (value) =>
        Array.isArray(value) &&
        value.length === 2 &&
        value.every(
          (n) =>
            typeof n === 'number' &&
            Number.isFinite(n) &&
            Math.abs(n) <= 1_000_000,
        ),
    ) ||
    (scale as number[]).some((n) => n === 0)
  )
    throw new ModelDocumentError(
      'MODEL_UV_PROJECTION_INVALID',
      '/projection',
      'Expected xy/xz/yz axes, finite nonzero UV scale and finite offset.',
    );
  const indices = axes.split('').map((axis) => 'xyz'.indexOf(axis)),
    positions = new Map(mesh.vertices.map((v) => [v.id, v.position]));
  return validateControlUv(
    mesh,
    mesh.faces.map((face) => ({
      faceId: face.id,
      corners: face.vertices.map((vertexId) => ({
        vertexId,
        uv: indices.map(
          (axis, i) =>
            positions.get(vertexId)![axis] * (scale as number[])[i] +
            (offset as number[])[i],
        ) as [number, number],
      })),
    })),
  );
}
/** Face-corner coordinates preserve seams without duplicating source vertices. */
export function validateControlUv(
  mesh: ControlMesh,
  value: unknown,
): ControlUv {
  const fail = (): never => {
    throw new ModelDocumentError(
      'MODEL_UV_INVALID',
      '/uv',
      'UV must cover every face corner exactly once using existing face/vertex IDs and finite bounded coordinates.',
    );
  };
  if (!Array.isArray(value) || value.length !== mesh.faces.length) fail();
  const faces = new Map(mesh.faces.map((f) => [f.id, f])),
    seen = new Set<string>();
  for (const row of value as ControlUv) {
    if (
      !row ||
      typeof row !== 'object' ||
      Object.keys(row).length !== 2 ||
      !Array.isArray(row.corners)
    )
      fail();
    const face = faces.get(row.faceId);
    if (!face || seen.has(row.faceId)) fail();
    seen.add(row.faceId);
    if (row.corners.length !== face!.vertices.length) fail();
    const vertices = new Set(face!.vertices);
    for (const corner of row.corners) {
      if (
        !corner ||
        typeof corner !== 'object' ||
        Object.keys(corner).length !== 2 ||
        !vertices.delete(corner.vertexId) ||
        !Array.isArray(corner.uv) ||
        corner.uv.length !== 2 ||
        corner.uv.some(
          (n) =>
            typeof n !== 'number' ||
            !Number.isFinite(n) ||
            Math.abs(n) > 1_000_000,
        )
      )
        fail();
    }
  }
  return structuredClone(value as ControlUv);
}
