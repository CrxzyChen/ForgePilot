import type { Vector3 } from '../contracts/model-geometry.ts';
import {
  CONTROL_MESH_LIMITS,
  validateControlMesh,
  type ControlMesh,
} from './control-mesh.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';
import { validateControlUv, type ControlUv } from './control-mesh-uv.ts';

const average = (points: Vector3[]): Vector3 =>
  [0, 1, 2].map(
    (axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length,
  ) as Vector3;

/** Uniform Catmull-Clark with cubic boundary interpolation.
 * Output identities are disposable internal tessellation IDs, never editing handles.
 * Control source is unchanged. Named creases are infinitely sharp, not semi-sharp.
 */
export function subdivideControlSurface(
  source: ControlMesh,
  levels: number,
  check: () => void = () => {},
  creaseEdges: string[] = [],
  sourceUv?: ControlUv,
): { mesh: ControlMesh; creaseEdges: string[]; uv?: ControlUv } {
  if (!Number.isInteger(levels) || levels < 0 || levels > 3)
    throw new ModelDocumentError(
      'CONTROL_MESH_SUBDIVISION_LEVEL',
      '/subdivision',
      'Expected an integer from zero to three.',
    );
  check();
  let mesh = validateControlMesh(source);
  let uv =
    sourceUv === undefined ? undefined : validateControlUv(mesh, sourceUv);
  const inputEdges = new Set(mesh.edges.map((edge) => edge.id));
  if (
    !Array.isArray(creaseEdges) ||
    creaseEdges.length > mesh.edges.length ||
    new Set(creaseEdges).size !== creaseEdges.length ||
    creaseEdges.some((id) => !inputEdges.has(id))
  )
    throw new ModelDocumentError(
      'CONTROL_MESH_CREASE_REFERENCE',
      '/creaseEdges',
      'Expected unique existing control edge IDs.',
    );
  let sharp = new Set(creaseEdges);
  for (let level = 0; level < levels; level++) {
    check();
    const vertices = [...mesh.vertices].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const edges = [...mesh.edges].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const faces = [...mesh.faces].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const corners = faces.reduce((sum, f) => sum + f.vertices.length, 0);
    if (
      vertices.length + edges.length + faces.length >
        CONTROL_MESH_LIMITS.vertices ||
      corners > CONTROL_MESH_LIMITS.faces ||
      corners * 4 > CONTROL_MESH_LIMITS.corners ||
      edges.length * 2 + corners > CONTROL_MESH_LIMITS.edges
    )
      throw new ModelDocumentError(
        'CONTROL_MESH_SUBDIVISION_BUDGET',
        '/subdivision',
        'Subdivision would exceed the derived topology budget.',
      );
    const positions = new Map(vertices.map((v) => [v.id, v.position]));
    const facePoints = new Map(
      faces.map((f) => [
        f.id,
        average(f.vertices.map((id) => positions.get(id)!)),
      ]),
    );
    const edgeFaces = new Map(edges.map((e) => [e.id, [] as string[]]));
    const vertexFaces = new Map(vertices.map((v) => [v.id, [] as string[]]));
    const vertexEdges = new Map(
      vertices.map((v) => [v.id, [] as typeof edges]),
    );
    faces.forEach((f) => {
      f.edges.forEach((id) => edgeFaces.get(id)!.push(f.id));
      f.vertices.forEach((id) => vertexFaces.get(id)!.push(f.id));
    });
    edges.forEach((e) =>
      e.vertices.forEach((id) => vertexEdges.get(id)!.push(e)),
    );
    const uvByFace = new Map(
      uv?.map((row) => [
        row.faceId,
        new Map(row.corners.map((c) => [c.vertexId, c.uv])),
      ]),
    );
    const nextUv: ControlUv = [];
    const output: ControlMesh = {
      schemaVersion: '1.0.0',
      vertices: [],
      edges: [],
      faces: [],
    };
    const vertexIds = new Map<string, string>(),
      edgeIds = new Map<string, string>(),
      faceIds = new Map<string, string>();
    vertices.forEach((v, i) => {
      if (i % 256 === 0) check();
      const incident = vertexEdges.get(v.id)!;
      const boundary = incident.filter(
        (e) => edgeFaces.get(e.id)!.length === 1 || sharp.has(e.id),
      );
      let position: Vector3;
      if (boundary.length >= 3) {
        position = [...v.position];
      } else if (boundary.length === 2) {
        const neighbors = boundary.map((e) =>
          positions.get(e.vertices.find((id) => id !== v.id)!)!,
        );
        position = v.position.map(
          (p, k) => (6 * p + neighbors[0][k] + neighbors[1][k]) / 8,
        ) as Vector3;
      } else {
        const n = incident.length;
        const f = average(
          vertexFaces.get(v.id)!.map((id) => facePoints.get(id)!),
        );
        const r = average(
          incident.map((e) =>
            average(e.vertices.map((id) => positions.get(id)!)),
          ),
        );
        position = v.position.map(
          (p, k) => (f[k] + 2 * r[k] + (n - 3) * p) / n,
        ) as Vector3;
      }
      const id = `vertex:sub-v${i}`;
      vertexIds.set(v.id, id);
      output.vertices.push({ id, position });
    });
    edges.forEach((e, i) => {
      const adjacent = edgeFaces.get(e.id)!;
      const samples = e.vertices.map((id) => positions.get(id)!);
      if (adjacent.length === 2 && !sharp.has(e.id))
        samples.push(...adjacent.map((id) => facePoints.get(id)!));
      const id = `vertex:sub-e${i}`;
      edgeIds.set(e.id, id);
      output.vertices.push({ id, position: average(samples) });
    });
    faces.forEach((f, i) => {
      const id = `vertex:sub-f${i}`;
      faceIds.set(f.id, id);
      output.vertices.push({ id, position: facePoints.get(f.id)! });
    });
    const edgeByEnds = new Map<string, string>();
    faces.forEach((f, i) => {
      if (i % 256 === 0) check();
      f.vertices.forEach((v, j) => {
        const loop = [
          vertexIds.get(v)!,
          edgeIds.get(f.edges[j])!,
          faceIds.get(f.id)!,
          edgeIds.get(f.edges[(j + f.edges.length - 1) % f.edges.length])!,
        ];
        const loopEdges = loop.map((a, k) => {
          const b = loop[(k + 1) % 4],
            key = JSON.stringify([a, b].sort());
          let id = edgeByEnds.get(key);
          if (!id) {
            id = `edge:sub-${output.edges.length}`;
            edgeByEnds.set(key, id);
            output.edges.push({ id, vertices: [a, b] });
          }
          return id;
        });
        output.faces.push({
          id: `face:sub-${i}-${j}`,
          vertices: loop,
          edges: loopEdges,
        });
        if (uv) {
          const coords = uvByFace.get(f.id)!,
            values = f.vertices.map((id) => coords.get(id)!);
          const current = values[j],
            next = values[(j + 1) % values.length],
            previous = values[(j + values.length - 1) % values.length];
          const mean = (
            a: [number, number],
            b: [number, number],
          ): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const center: [number, number] = [0, 1].map(
            (axis) =>
              values.reduce((sum, p) => sum + p[axis], 0) / values.length,
          ) as [number, number];
          const points = [
            current,
            mean(current, next),
            center,
            mean(previous, current),
          ];
          nextUv.push({
            faceId: `face:sub-${i}-${j}`,
            corners: loop.map((vertexId, k) => ({ vertexId, uv: points[k] })),
          });
        }
      });
    });
    const nextSharp = new Set<string>();
    for (const edge of edges)
      if (sharp.has(edge.id)) {
        for (const vertex of edge.vertices) {
          const key = JSON.stringify(
            [vertexIds.get(vertex)!, edgeIds.get(edge.id)!].sort(),
          );
          nextSharp.add(edgeByEnds.get(key)!);
        }
      }
    sharp = nextSharp;
    mesh = validateControlMesh(output);
    if (uv) uv = nextUv;
  }
  check();
  return { mesh, creaseEdges: [...sharp].sort(), ...(uv ? { uv } : {}) };
}

export function subdivideControlMesh(
  source: ControlMesh,
  levels: number,
  check: () => void = () => {},
  creaseEdges: string[] = [],
): ControlMesh {
  return subdivideControlSurface(source, levels, check, creaseEdges).mesh;
}
