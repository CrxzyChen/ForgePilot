import { ModelDocumentError } from '../contracts/model-error.ts';
import type { ControlMesh } from './control-mesh.ts';
import type { ControlTriangle } from './control-mesh-build.ts';

/** Per-corner smoothing islands; never join across marked edges or distinct vertices. */
export function controlNormalGroups(
  mesh: ControlMesh,
  triangles: ControlTriangle[],
  creaseEdges: string[],
  check: () => void = () => {},
): string[] {
  if (!creaseEdges.length) return triangles.flatMap((t) => t.vertexIds);
  const sharp = new Set(creaseEdges);
  const parent = new Map<string, string>();
  const corner = (vertex: string, face: string) =>
    JSON.stringify([vertex, face]);
  const uses = new Map<string, string[]>();
  for (const face of mesh.faces) {
    check();
    for (const vertex of face.vertices) {
      const key = corner(vertex, face.id);
      parent.set(key, key);
    }
    for (const edge of face.edges) {
      const faces = uses.get(edge) ?? [];
      faces.push(face.id);
      uses.set(edge, faces);
    }
  }
  function root(key: string): string {
    if (!parent.has(key))
      throw new ModelDocumentError(
        'CONTROL_MESH_NORMAL_REFERENCE',
        '',
        'Derived triangle references a missing face corner.',
      );
    let current = key;
    while (parent.get(current)! !== current) current = parent.get(current)!;
    while (key !== current) {
      const next = parent.get(key)!;
      parent.set(key, current);
      key = next;
    }
    return current;
  }
  for (const edge of mesh.edges) {
    check();
    const faces = uses.get(edge.id)!;
    if (sharp.has(edge.id) || faces.length !== 2) continue;
    for (const vertex of edge.vertices) {
      const a = root(corner(vertex, faces[0])),
        b = root(corner(vertex, faces[1]));
      if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
    }
  }
  return triangles.flatMap((t) =>
    t.vertexIds.map((vertex) => root(corner(vertex, t.faceId))),
  );
}

/** Angle-weighted final-surface normals. Distinct source IDs are never welded. */
export function smoothControlNormals(
  positions: number[],
  ids: string[],
  check: () => void = () => {},
): number[] {
  if (positions.length !== ids.length * 3 || ids.length % 3 !== 0)
    throw new ModelDocumentError(
      'CONTROL_MESH_NORMAL_INPUT',
      '',
      'Invalid derived triangle mapping.',
    );
  const sums = new Map<string, number[]>();
  for (let i = 0; i < ids.length; i += 3) {
    if (i % 768 === 0) check();
    const points = [0, 1, 2].map((j) =>
      positions.slice((i + j) * 3, (i + j + 1) * 3),
    );
    for (let j = 0; j < 3; j++) {
      const a = points[(j + 1) % 3].map((v, k) => v - points[j][k]);
      const b = points[(j + 2) % 3].map((v, k) => v - points[j][k]);
      const cross = [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
      const length = Math.hypot(...cross);
      if (!Number.isFinite(length) || length === 0)
        throw new ModelDocumentError(
          'CONTROL_MESH_NORMAL_DEGENERATE',
          '',
          'Cannot smooth a degenerate triangle.',
        );
      const angle = Math.atan2(
        length,
        a.reduce((sum, v, k) => sum + v * b[k], 0),
      );
      const sum = sums.get(ids[i + j]) ?? [0, 0, 0];
      cross.forEach((v, k) => {
        sum[k] += (v / length) * angle;
      });
      sums.set(ids[i + j], sum);
    }
  }
  const normals = new Map<string, number[]>();
  for (const [id, sum] of sums) {
    const length = Math.hypot(...sum);
    if (!Number.isFinite(length) || length < 1e-12)
      throw new ModelDocumentError(
        'CONTROL_MESH_NORMAL_CANCELLED',
        `/vertices/${id}`,
        'Incident normals cancel; repair the surface or use flat shading.',
      );
    normals.set(
      id,
      sum.map((v) => v / length),
    );
  }
  check();
  return ids.flatMap((id) => normals.get(id)!);
}
