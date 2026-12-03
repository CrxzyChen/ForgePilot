import type { Vector3 } from '../contracts/model-geometry.ts';
import { validateControlMesh, type ControlMesh } from './control-mesh.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';
import { validateControlUv, type ControlUv } from './control-mesh-uv.ts';

/** Derived symmetric normal offset. Source identities and coordinates are untouched. */
export function thickenControlSurface(
  input: ControlMesh,
  thickness: number,
  check: () => void = () => {},
  sourceUv?: ControlUv,
): { mesh: ControlMesh; uv?: ControlUv } {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_THICKNESS_INVALID',
      '/thickness',
      message,
    );
  };
  if (!Number.isFinite(thickness) || thickness <= 0 || thickness > 1_000_000)
    fail('Expected positive finite thickness within coordinate budget.');
  const source = validateControlMesh(input);
  const uvByFace = new Map(
    sourceUv
      ? validateControlUv(source, sourceUv).map((f) => [
          f.faceId,
          new Map(f.corners.map((c) => [c.vertexId, c.uv])),
        ])
      : [],
  );
  const outputUv: ControlUv = [];
  if (
    source.vertices.length * 2 > 50_000 ||
    source.faces.length * 2 + source.edges.length > 100_000
  )
    fail('Thickness exceeds derived mesh budget.');
  const points = new Map(source.vertices.map((v) => [v.id, v.position]));
  const normals = new Map(
    source.vertices.map((v) => [v.id, [0, 0, 0] as Vector3]),
  );
  const incidence = new Map<string, { count: number; a: string; b: string }>();
  for (const face of source.faces) {
    check();
    const n: Vector3 = [0, 0, 0];
    face.vertices.forEach((id, i) => {
      const next = face.vertices[(i + 1) % face.vertices.length],
        a = points.get(id)!,
        b = points.get(next)!;
      n[0] += (a[1] - b[1]) * (a[2] + b[2]);
      n[1] += (a[2] - b[2]) * (a[0] + b[0]);
      n[2] += (a[0] - b[0]) * (a[1] + b[1]);
      const edge = face.edges[i],
        entry = incidence.get(edge);
      if (entry) entry.count++;
      else incidence.set(edge, { count: 1, a: id, b: next });
    });
    for (const id of face.vertices) {
      const sum = normals.get(id)!;
      for (let axis = 0; axis < 3; axis++) sum[axis] += n[axis];
    }
  }
  const result: ControlMesh = {
    schemaVersion: '1.0.0',
    vertices: [],
    edges: [],
    faces: [],
  };
  const ids = new Map(source.vertices.map((v, i) => [v.id, i]));
  const id = (sourceId: string, layer: number) =>
    `vertex:shell-${layer}-${ids.get(sourceId)}`;
  for (const vertex of source.vertices) {
    check();
    const normal = normals.get(vertex.id)!,
      length = Math.hypot(...normal);
    if (length < 1e-12) fail(`Undefined surface normal at ${vertex.id}.`);
    for (const layer of [0, 1])
      result.vertices.push({
        id: id(vertex.id, layer),
        position: vertex.position.map(
          (v, axis) =>
            v +
            (normal[axis] / length) * thickness * (layer === 0 ? 0.5 : -0.5),
        ) as Vector3,
      });
  }
  const edges = new Map<string, string>();
  const addFace = (vertices: string[], coords?: [number, number][]) => {
    const edgeIds = vertices.map((a, i) => {
      const pair = [a, vertices[(i + 1) % vertices.length]].sort() as [
          string,
          string,
        ],
        key = JSON.stringify(pair);
      if (!edges.has(key)) {
        const eid = `edge:shell-${edges.size}`;
        edges.set(key, eid);
        result.edges.push({ id: eid, vertices: pair });
      }
      return edges.get(key)!;
    });
    const faceId = `face:shell-${result.faces.length}`;
    result.faces.push({ id: faceId, vertices, edges: edgeIds });
    if (coords)
      outputUv.push({
        faceId,
        corners: vertices.map((vertexId, i) => ({ vertexId, uv: coords[i] })),
      });
  };
  for (const face of source.faces) {
    check();
    const coords = uvByFace.get(face.id);
    addFace(
      face.vertices.map((v) => id(v, 0)),
      coords ? face.vertices.map((v) => coords.get(v)!) : undefined,
    );
    const reversed = [...face.vertices].reverse();
    addFace(
      reversed.map((v) => id(v, 1)),
      coords ? reversed.map((v) => coords.get(v)!) : undefined,
    );
  }
  for (const edge of incidence.values())
    if (edge.count === 1) {
      check();
      const a = points.get(edge.a)!,
        b = points.get(edge.b)!,
        length = Math.hypot(...a.map((v, i) => v - b[i]));
      addFace(
        [id(edge.b, 0), id(edge.a, 0), id(edge.a, 1), id(edge.b, 1)],
        sourceUv
          ? [
              [0, 0],
              [length, 0],
              [length, thickness],
              [0, thickness],
            ]
          : undefined,
      );
    }
  const mesh = validateControlMesh(result);
  return {
    mesh,
    ...(sourceUv ? { uv: validateControlUv(mesh, outputUv) } : {}),
  };
}
export function thickenControlMesh(
  input: ControlMesh,
  thickness: number,
  check: () => void = () => {},
): ControlMesh {
  return thickenControlSurface(input, thickness, check).mesh;
}
