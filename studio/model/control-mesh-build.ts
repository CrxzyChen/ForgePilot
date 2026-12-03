import type {
  ModelGeometryResult,
  ModelMesh,
  Vector3,
} from '../contracts/model-geometry.ts';
import { validateControlMesh } from './control-mesh.ts';
import { triangulate } from './polygon-triangulation.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';

export type ControlTriangle = {
  faceId: string;
  vertexIds: [string, string, string];
  positions: [Vector3, Vector3, Vector3];
  normal: Vector3;
};

/** Adapter for the existing preview/resource geometry contract, not a new source format. */
export function controlMeshGeometry(
  value: unknown,
  binding: {
    modelId: string;
    partId: string;
    materialId: string;
    color: [number, number, number, number];
  },
  check?: () => void,
): ModelGeometryResult {
  for (const key of ['modelId', 'partId', 'materialId'] as const)
    if (
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(binding[key]) ||
      binding[key].length > 160
    )
      throw new ModelDocumentError(
        'CONTROL_MESH_ID',
        `/${key}`,
        'Invalid semantic binding.',
      );
  if (
    !Array.isArray(binding.color) ||
    binding.color.length !== 4 ||
    binding.color.some((n) => !Number.isFinite(n) || n < 0 || n > 1)
  )
    throw new ModelDocumentError(
      'CONTROL_MESH_COLOR',
      '/color',
      'Expected four color channels in [0,1].',
    );
  const triangles = buildControlMesh(value, check);
  const bounds = {
    min: [Infinity, Infinity, Infinity] as Vector3,
    max: [-Infinity, -Infinity, -Infinity] as Vector3,
  };
  const mesh: ModelMesh = {
    partId: binding.partId,
    sourcePartId: binding.partId,
    materialId: binding.materialId,
    positions: [],
    normals: [],
    indices: [],
    uvs: [],
    bounds,
  };
  for (const triangle of triangles) {
    check?.();
    for (const point of triangle.positions) {
      mesh.indices.push(mesh.indices.length);
      mesh.positions.push(...point);
      mesh.normals.push(...triangle.normal);
      // No authored UVs yet: solid-color adapter only, never claim texture support.
      mesh.uvs.push(0, 0);
      for (let axis = 0; axis < 3; axis++) {
        bounds.min[axis] = Math.min(bounds.min[axis], point[axis]);
        bounds.max[axis] = Math.max(bounds.max[axis], point[axis]);
      }
    }
  }
  return {
    modelId: binding.modelId,
    generatorVersion: 'forgepilot-control-mesh-1',
    materials: [
      {
        id: binding.materialId,
        name: binding.materialId,
        baseColor: [...binding.color],
      },
    ],
    meshes: [mesh],
    triangleCount: triangles.length,
    bounds,
  };
}

/** Derived triangles retain source identity; tessellation offsets are not public edit handles. */
export function buildControlMesh(
  value: unknown,
  check: () => void = () => {},
): ControlTriangle[] {
  check();
  const mesh = validateControlMesh(value);
  const vertices = new Map(mesh.vertices.map((v) => [v.id, v.position]));
  const triangles: ControlTriangle[] = [];
  // Record ordering must not change triangulation or artifact identity.
  const faces = [...mesh.faces].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  for (const face of faces) {
    check();
    const path = `/faces/${face.id}`;
    const points = face.vertices.map((id) => vertices.get(id)!);
    const origin = points[0];
    // Translate before measuring to avoid tolerances depending on world position.
    const local = points.map((p) => p.map((v, i) => v - origin[i]) as Vector3);
    const normal: Vector3 = [0, 0, 0];
    for (let i = 0; i < local.length; i++) {
      const a = local[i],
        b = local[(i + 1) % local.length];
      normal[0] += a[1] * b[2] - a[2] * b[1];
      normal[1] += a[2] * b[0] - a[0] * b[2];
      normal[2] += a[0] * b[1] - a[1] * b[0];
    }
    const extent = Math.max(...local.flat().map(Math.abs));
    const length = Math.hypot(...normal);
    if (!extent || length <= Number.EPSILON * extent * extent * 64)
      throw new ModelDocumentError(
        'CONTROL_MESH_FACE_AREA',
        path,
        'Face has no reliable area.',
      );
    const axis = normal
      .map(Math.abs)
      .indexOf(Math.max(...normal.map(Math.abs)));
    const axes = [0, 1, 2].filter((i) => i !== axis);
    // Normalize to reuse bounded polygon tessellation independent of model scale.
    const projected = local.map(
      (p) => [p[axes[0]] / extent, p[axes[1]] / extent] as [number, number],
    );
    const area = projected.reduce((sum, p, i) => {
      const q = projected[(i + 1) % projected.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0);
    for (const triangle of triangulate(projected, path)) {
      const indices = area < 0 ? [...triangle].reverse() : triangle;
      const positions = indices.map((i) => [...points[i]]) as [
        Vector3,
        Vector3,
        Vector3,
      ];
      const [a, b, c] = positions;
      const ab = b.map((v, i) => v - a[i]);
      const ac = c.map((v, i) => v - a[i]);
      const n: Vector3 = [
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ];
      const magnitude = Math.hypot(...n);
      if (magnitude <= Number.EPSILON * extent * extent * 64)
        throw new ModelDocumentError(
          'CONTROL_MESH_TRIANGLE_AREA',
          path,
          'Degenerate triangle.',
        );
      triangles.push({
        faceId: face.id,
        vertexIds: indices.map((i) => face.vertices[i]) as [
          string,
          string,
          string,
        ],
        positions,
        normal: n.map((v) => v / magnitude) as Vector3,
      });
    }
  }
  check();
  return triangles;
}
