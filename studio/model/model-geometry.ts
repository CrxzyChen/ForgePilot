import type {
  Vector3,
  ModelMesh,
  ModelGeometryResult,
} from '../contracts/model-geometry.ts';

import { triangulate } from './polygon-triangulation.ts';
import { createScalarResolver, parseModelRecipe } from './model-recipe.ts';
import { resolveMaterialSources } from './material-source.ts';
import { materialTextureIds } from './material-textures.ts';
import { buildLoftSurface } from './model-loft.ts';
import { buildSweepSurface } from './model-sweep.ts';
import {
  type Geometry,
  type ModelPart,
  type ModelRecipe,
  type Scalar,
} from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

type V2 = [number, number];
type Matrix = number[];

const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const sub = (a: Vector3, b: Vector3): Vector3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export function multiplyModelMatrices(a: Matrix, b: Matrix): Matrix {
  return Array.from({ length: 16 }, (_, i) => {
    const row = i % 4,
      col = Math.floor(i / 4);
    return (
      a[row] * b[col * 4] +
      a[row + 4] * b[col * 4 + 1] +
      a[row + 8] * b[col * 4 + 2] +
      a[row + 12] * b[col * 4 + 3]
    );
  });
}
export function transformModelPoint(m: Matrix, p: Vector3): Vector3 {
  return [0, 1, 2].map(
    (i) => m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12],
  ) as Vector3;
}
function localMatrix(
  part: ModelPart,
  evaluate: (s: Scalar, p: string) => number,
  copy = 0,
): Matrix {
  const path = `/parts/${part.id}`;
  const t = part.transform.translation.map(
    (v, i) =>
      evaluate(v, path) +
      (part.array ? evaluate(part.array.step[i], path) * copy : 0),
  );
  return composeModelMatrix(
    t,
    part.transform.rotation,
    part.transform.scale.map((v) => evaluate(v, path)),
  );
}

/** Shared column-major TRS composition; callers validate finite inputs and unit rotation. */
export function composeModelMatrix(
  t: readonly number[],
  rotation: readonly number[],
  scale: readonly number[],
): Matrix {
  const [sx, sy, sz] = scale;
  const [x, y, z, w] = rotation;
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    ...t,
    1,
  ];
}
function error(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}

/** Shared derived transforms keyed by semantic instance IDs. Input must be a validated recipe. */
export function modelPartTransforms(recipe: ModelRecipe): Map<string, Matrix> {
  const evaluate = createScalarResolver(recipe);
  const parts = new Map(recipe.parts.map((part) => [part.id, part]));
  const result = new Map<string, Matrix>();
  const world = (part: ModelPart): Matrix => {
    if (result.has(part.id)) return result.get(part.id)!;
    const parent = part.parentId ? world(parts.get(part.parentId)!) : IDENTITY;
    const matrix = multiplyModelMatrices(parent, localMatrix(part, evaluate));
    result.set(part.id, matrix);
    return matrix;
  };
  for (const part of recipe.parts) {
    world(part);
    for (const [index, id] of (part.array?.instanceIds ?? []).entries())
      result.set(
        id,
        multiplyModelMatrices(
          part.parentId ? world(parts.get(part.parentId)!) : IDENTITY,
          localMatrix(part, evaluate, index + 1),
        ),
      );
  }
  return result;
}

/** Deterministic headless mesh adapter; caller owns publication and worker lifetime. */
export function buildModelGeometry(
  source: string,
  options: {
    triangleBudget?: number;
    shouldCancel?: () => boolean;
    materialSources?: ReadonlyMap<string, string>;
    includeSourceVertexIds?: boolean;
  } = {},
): ModelGeometryResult {
  const parsed = parseModelRecipe(source);
  const recipe = parsed.materials.some((m) => m.sourceMaterialId)
    ? resolveMaterialSources(parsed, options.materialSources)
    : parsed;
  const evaluate = createScalarResolver(recipe);
  const budget = options.triangleBudget ?? 100_000;
  if (!Number.isInteger(budget) || budget < 0 || budget > 100_000)
    error(
      'MODEL_TRIANGLE_BUDGET',
      '',
      'Budget must be an integer from 0 to 100000.',
    );
  let triangleCount = 0;
  const check = () => {
    if (options.shouldCancel?.())
      error('MODEL_BUILD_CANCELLED', '', 'Build cancelled.');
  };
  check();
  const matrices = modelPartTransforms(recipe);
  const meshes: ModelMesh[] = [];
  const sorted = [...recipe.parts].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  for (const part of sorted) {
    const instances = [part.id, ...(part.array?.instanceIds ?? [])];
    for (let instance = 0; instance < instances.length; instance++) {
      check();
      const path = `/parts/${part.id}/geometry`;
      const m = matrices.get(instances[instance])!;
      const mesh: ModelMesh = {
        partId: instances[instance],
        sourcePartId: part.id,
        materialId: part.materialId,
        positions: [],
        normals: [],
        uvs: [],
        indices: [],
        bounds: {
          min: [Infinity, Infinity, Infinity],
          max: [-Infinity, -Infinity, -Infinity],
        },
      };
      const smoothSphere =
        part.geometry.kind === 'sphere' && part.geometry.shading === 'smooth';
      // Cofactor columns are inverse-transpose times determinant. All authored
      // scales are positive; normalization removes the positive determinant.
      // Parent nonuniform transforms can introduce shear, so local radial
      // vectors must not be transformed with the ordinary position matrix.
      const nx = cross([m[4], m[5], m[6]], [m[8], m[9], m[10]]),
        ny = cross([m[8], m[9], m[10]], [m[0], m[1], m[2]]),
        nz = cross([m[0], m[1], m[2]], [m[4], m[5], m[6]]);
      const triangle = (
        a: Vector3,
        b: Vector3,
        c: Vector3,
        desired: Vector3,
        uv: [V2, V2, V2] = [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        sourceIds?: [string, string, string],
      ) => {
        if (triangleCount >= budget)
          error(
            'MODEL_TRIANGLE_BUDGET',
            path,
            'Expanded geometry exceeds triangle budget.',
          );
        if (triangleCount % 256 === 0) check();
        const localNormal = cross(sub(b, a), sub(c, a));
        if (localNormal.reduce((n, v, i) => n + v * desired[i], 0) < 0) {
          [b, c] = [c, b];
          uv = [uv[0], uv[2], uv[1]];
          if (sourceIds) sourceIds = [sourceIds[0], sourceIds[2], sourceIds[1]];
        }
        const points = [a, b, c].map((p) => transformModelPoint(m, p));
        const n = cross(sub(points[1], points[0]), sub(points[2], points[0]));
        const length = Math.hypot(...n);
        if (!Number.isFinite(length) || length <= 1e-18)
          error(
            'MODEL_TRIANGLE_DEGENERATE',
            path,
            'Transformed triangle is degenerate or numerically unstable.',
          );
        points.forEach((p, i) => {
          if (sourceIds && options.includeSourceVertexIds)
            (mesh.sourceVertexIds ??= []).push(sourceIds[i]);
          p.forEach((v, axis) => {
            if (!Number.isFinite(v) || Math.abs(v) > 1_000_000)
              error(
                'MODEL_WORLD_BOUNDS',
                path,
                'Transformed coordinates exceed the model budget.',
              );
            mesh.bounds.min[axis] = Math.min(mesh.bounds.min[axis], v);
            mesh.bounds.max[axis] = Math.max(mesh.bounds.max[axis], v);
          });
          mesh.indices.push(mesh.indices.length);
          mesh.positions.push(...p);
          if (smoothSphere) {
            const radial = [a, b, c][i];
            const normal = nx.map(
              (v, axis) =>
                v * radial[0] + ny[axis] * radial[1] + nz[axis] * radial[2],
            );
            const magnitude = Math.hypot(...normal);
            if (!Number.isFinite(magnitude) || magnitude <= 1e-18)
              error(
                'MODEL_NORMAL_INVALID',
                path,
                'Transformed sphere normal is degenerate.',
              );
            mesh.normals.push(...normal.map((v) => v / magnitude));
          } else mesh.normals.push(...n.map((v) => v / length));
          mesh.uvs.push(...uv[i]);
        });
        triangleCount++;
      };
      const quad = (
        a: Vector3,
        b: Vector3,
        c: Vector3,
        d: Vector3,
        normal: Vector3,
      ) => {
        triangle(a, b, c, normal);
        triangle(a, c, d, normal, [
          [0, 0],
          [1, 1],
          [0, 1],
        ]);
      };
      const g: Exclude<Geometry, { kind: 'loft' | 'sweep' }> =
        part.geometry.kind === 'loft'
          ? {
              kind: 'controlMesh',
              ...buildLoftSurface(part.geometry, check),
              shading: 'smooth',
            }
          : part.geometry.kind === 'sweep'
            ? {
                kind: 'controlMesh',
                ...buildSweepSurface(part.geometry, check),
                shading: 'smooth',
              }
            : part.geometry;
      if (g.kind === 'controlMesh') {
        if (
          materialTextureIds(
            recipe.materials.find(
              (material) => material.id === part.materialId,
            ) ?? {},
          ).length &&
          !g.uv
        )
          error(
            'MODEL_CONTROL_MESH_UV_REQUIRED',
            path,
            'Textured control mesh requires authored face-corner UVs.',
          );
        const surface = g.subdivision
          ? subdivideControlSurface(
              g.mesh,
              g.subdivision,
              check,
              g.creaseEdges,
              g.uv,
            )
          : { mesh: g.mesh, creaseEdges: g.creaseEdges ?? [], uv: g.uv };
        const uvByFace = new Map(
          surface.uv?.map((row) => [
            row.faceId,
            new Map(row.corners.map((c) => [c.vertexId, c.uv])),
          ]),
        );
        const controlTriangles = buildControlMesh(surface.mesh, check);
        const framesByFace = new Map(
          g.frames?.faces.map((face) => [
            face.faceId,
            new Map(face.corners.map((corner) => [corner.vertexId, corner])),
          ]),
        );
        for (const face of controlTriangles) {
          const normalOffset = mesh.normals.length;
          triangle(
            ...face.positions,
            face.normal,
            surface.uv
              ? (face.vertexIds.map((id) =>
                  uvByFace.get(face.faceId)!.get(id)!,
                ) as [V2, V2, V2])
              : [
                  [0, 0],
                  [0, 0],
                  [0, 0],
                ],
            g.subdivision ? undefined : face.vertexIds,
          );
          if (g.frames) {
            for (const [cornerIndex, id] of face.vertexIds.entries()) {
              const frame = framesByFace.get(face.faceId)!.get(id)!;
              const normal = nx.map(
                (value, axis) =>
                  value * frame.normal[0] +
                  ny[axis] * frame.normal[1] +
                  nz[axis] * frame.normal[2],
              );
              const length = Math.hypot(...normal);
              if (!Number.isFinite(length) || length <= 1e-18)
                error(
                  'MODEL_NORMAL_INVALID',
                  path,
                  'Transformed authored normal is singular.',
                );
              const normalized = normal.map((value) => value / length);
              mesh.normals.splice(
                normalOffset + cornerIndex * 3,
                3,
                ...normalized,
              );
              if (frame.tangent) {
                const tangent = [0, 1, 2].map(
                  (axis) =>
                    m[axis] * frame.tangent![0] +
                    m[4 + axis] * frame.tangent![1] +
                    m[8 + axis] * frame.tangent![2],
                );
                const dot = tangent.reduce(
                  (sum, value, axis) => sum + value * normalized[axis],
                  0,
                );
                const orthogonal = tangent.map(
                  (value, axis) => value - dot * normalized[axis],
                );
                const size = Math.hypot(...orthogonal);
                if (!Number.isFinite(size) || size <= 1e-18)
                  error(
                    'MODEL_TANGENT_INVALID',
                    path,
                    'Transformed authored tangent is singular.',
                  );
                (mesh.tangents ??= []).push(
                  ...orthogonal.map((value) => value / size),
                  frame.tangent[3],
                );
              }
            }
          }
        }
        if (g.shading === 'smooth')
          mesh.normals = smoothControlNormals(
            mesh.positions,
            controlNormalGroups(
              surface.mesh,
              controlTriangles,
              surface.creaseEdges,
              check,
            ),
            check,
          );
      } else if (g.kind === 'box') {
        const [x, y, z] = g.size.map((s) => evaluate(s, path) / 2);
        quad([-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z], [0, 0, 1]);
        quad([x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z], [0, 0, -1]);
        quad([x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z], [1, 0, 0]);
        quad([-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z], [-1, 0, 0]);
        quad([-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z], [0, 1, 0]);
        quad([-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z], [0, -1, 0]);
      } else if (g.kind === 'plane') {
        const [x, z] = g.size.map((s) => evaluate(s, path) / 2);
        quad([-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [0, 1, 0]);
      } else if (g.kind === 'sphere') {
        const radius = evaluate(g.radius, path);
        const point = (ring: number, segment: number): Vector3 => {
          if (ring === 0) return [0, radius, 0];
          if (ring === g.rings) return [0, -radius, 0];
          const latitude = (Math.PI * ring) / g.rings,
            longitude = (2 * Math.PI * (segment % g.segments)) / g.segments;
          return [
            radius * Math.sin(latitude) * Math.cos(longitude),
            radius * Math.cos(latitude),
            radius * Math.sin(latitude) * Math.sin(longitude),
          ];
        };
        for (let r = 0; r < g.rings; r++)
          for (let s = 0; s < g.segments; s++) {
            const a = point(r, s),
              b = point(r + 1, s),
              c = point(r + 1, s + 1),
              d = point(r, s + 1);
            if (r !== g.rings - 1)
              triangle(a, b, c, b, [
                [s / g.segments, r / g.rings],
                [s / g.segments, (r + 1) / g.rings],
                [(s + 1) / g.segments, (r + 1) / g.rings],
              ]);
            if (r !== 0)
              triangle(a, c, d, a, [
                [s / g.segments, r / g.rings],
                [(s + 1) / g.segments, (r + 1) / g.rings],
                [(s + 1) / g.segments, r / g.rings],
              ]);
          }
      } else if (g.kind === 'cylinder') {
        const radius = evaluate(g.radius, path),
          y = evaluate(g.height, path) / 2;
        for (let s = 0; s < g.segments; s++) {
          const a = (2 * Math.PI * s) / g.segments,
            b = (2 * Math.PI * ((s + 1) % g.segments)) / g.segments;
          const p: Vector3 = [Math.cos(a) * radius, -y, Math.sin(a) * radius],
            q: Vector3 = [Math.cos(b) * radius, -y, Math.sin(b) * radius];
          const topP: Vector3 = [p[0], y, p[2]],
            topQ: Vector3 = [q[0], y, q[2]];
          triangle(
            p,
            q,
            topQ,
            [
              Math.cos(a + (2 * Math.PI) / g.segments / 2),
              0,
              Math.sin(a + (2 * Math.PI) / g.segments / 2),
            ],
            [
              [s / g.segments, 0],
              [(s + 1) / g.segments, 0],
              [(s + 1) / g.segments, 1],
            ],
          );
          triangle(
            p,
            topQ,
            topP,
            [p[0] + q[0], 0, p[2] + q[2]],
            [
              [s / g.segments, 0],
              [(s + 1) / g.segments, 1],
              [s / g.segments, 1],
            ],
          );
          const capUV = (v: Vector3): V2 => [
            v[0] / radius / 2 + 0.5,
            v[2] / radius / 2 + 0.5,
          ];
          triangle(
            [0, y, 0],
            topP,
            topQ,
            [0, 1, 0],
            [[0.5, 0.5], capUV(topP), capUV(topQ)],
          );
          triangle(
            [0, -y, 0],
            q,
            p,
            [0, -1, 0],
            [[0.5, 0.5], capUV(q), capUV(p)],
          );
        }
      } else {
        const outline = g.outline,
          caps = triangulate(outline, path),
          y = evaluate(g.depth, path) / 2;
        const minX = Math.min(...outline.map((p) => p[0])),
          maxX = Math.max(...outline.map((p) => p[0]));
        const minZ = Math.min(...outline.map((p) => p[1])),
          maxZ = Math.max(...outline.map((p) => p[1]));
        const capUV = (i: number): V2 => [
          (outline[i][0] - minX) / (maxX - minX),
          (outline[i][1] - minZ) / (maxZ - minZ),
        ];
        for (const [a, b, c] of caps)
          for (const sign of [-1, 1])
            triangle(
              [outline[a][0], y * sign, outline[a][1]],
              [outline[b][0], y * sign, outline[b][1]],
              [outline[c][0], y * sign, outline[c][1]],
              [0, sign, 0],
              [capUV(a), capUV(b), capUV(c)],
            );
        const area = outline.reduce((sum, p, i) => {
          const q = outline[(i + 1) % outline.length];
          return sum + p[0] * q[1] - q[0] * p[1];
        }, 0);
        outline.forEach((p, i) => {
          const q = outline[(i + 1) % outline.length],
            sign = Math.sign(area);
          quad(
            [p[0], -y, p[1]],
            [q[0], -y, q[1]],
            [q[0], y, q[1]],
            [p[0], y, p[1]],
            [(q[1] - p[1]) * sign, 0, (p[0] - q[0]) * sign],
          );
        });
      }
      meshes.push(mesh);
    }
  }
  check();
  const bounds = meshes.length
    ? {
        min: [0, 1, 2].map((axis) =>
          Math.min(...meshes.map((m) => m.bounds.min[axis])),
        ) as Vector3,
        max: [0, 1, 2].map((axis) =>
          Math.max(...meshes.map((m) => m.bounds.max[axis])),
        ) as Vector3,
      }
    : null;
  return {
    modelId: recipe.modelId,
    generatorVersion: recipe.generatorVersion,
    materials: [...recipe.materials].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    ),
    meshes,
    triangleCount,
    bounds,
  };
}
import { buildControlMesh } from './control-mesh-build.ts';
import {
  smoothControlNormals,
  controlNormalGroups,
} from './control-mesh-normals.ts';
import { subdivideControlSurface } from './control-mesh-subdivision.ts';

