import type { Vector3 } from '../contracts/model-geometry.ts';
import {
  CONTROL_MESH_LIMITS,
  validateControlMesh,
  type ControlMesh,
} from './control-mesh.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';

export type ExtrudeCorner = {
  sourceVertexId: string;
  vertexId: string;
  verticalEdgeId: string;
  topEdgeId: string;
  sideFaceId: string;
};

export type MirrorVertexPair = { sourceId: string; targetId: string };

/** One-shot symmetry with explicit correspondence; self-pairs project seam vertices. */
export function mirrorControlVertices(
  source: ControlMesh,
  input: { axis: 'x' | 'y' | 'z'; plane: number; pairs: MirrorVertexPair[] },
): ControlMesh {
  const mesh = validateControlMesh(source);
  const axis = ['x', 'y', 'z'].indexOf(input.axis);
  const reject = (path: string, message: string): never => {
    throw new ModelDocumentError('MODEL_MIRROR_ARGUMENT', path, message);
  };
  if (axis < 0) reject('/axis', 'Expected x, y or z.');
  if (
    typeof input.plane !== 'number' ||
    !Number.isFinite(input.plane) ||
    Math.abs(input.plane) > CONTROL_MESH_LIMITS.magnitude
  )
    reject('/plane', 'Mirror plane exceeds the coordinate budget.');
  if (
    !Array.isArray(input.pairs) ||
    input.pairs.length < 1 ||
    input.pairs.length > CONTROL_MESH_LIMITS.vertices
  )
    reject('/pairs', 'Expected a bounded, nonempty correspondence list.');
  const vertices = new Map(mesh.vertices.map((v) => [v.id, v]));
  const used = new Set<string>();
  for (const pair of input.pairs) {
    if (
      !pair ||
      typeof pair !== 'object' ||
      Object.keys(pair).sort().join(',') !== 'sourceId,targetId'
    )
      reject('/pairs', 'Expected sourceId and targetId only.');
    if (!vertices.has(pair.sourceId) || !vertices.has(pair.targetId))
      reject('/pairs', 'Correspondence references a missing vertex.');
    if (used.has(pair.sourceId) || used.has(pair.targetId))
      reject('/pairs', 'Each vertex may participate in only one pair.');
    used.add(pair.sourceId);
    used.add(pair.targetId);
  }
  for (const pair of input.pairs) {
    const target = vertices.get(pair.targetId)!;
    target.position = [...vertices.get(pair.sourceId)!.position];
    target.position[axis] =
      pair.sourceId === pair.targetId
        ? input.plane
        : 2 * input.plane - target.position[axis];
  }
  return validateControlMesh(mesh);
}

/** Retains the selected face identity as the cap; new topology is explicitly named. */
export function extrudeControlFace(
  source: ControlMesh,
  input: {
    faceId: string;
    offset: Vector3;
    corners: ExtrudeCorner[];
  },
): ControlMesh {
  const mesh = validateControlMesh(source);
  const face = mesh.faces.find((face) => face.id === input.faceId);
  if (!face)
    throw new ModelDocumentError(
      'MODEL_FACE_MISSING',
      '/faceId',
      'Face not found.',
    );
  if (
    !Array.isArray(input.offset) ||
    input.offset.length !== 3 ||
    input.offset.some(
      (n) =>
        typeof n !== 'number' ||
        !Number.isFinite(n) ||
        Math.abs(n) > CONTROL_MESH_LIMITS.magnitude,
    ) ||
    Math.hypot(...input.offset) === 0
  )
    throw new ModelDocumentError(
      'MODEL_EXTRUDE_OFFSET',
      '/offset',
      'Expected a finite nonzero offset with each axis within the coordinate budget.',
    );
  if (
    !Array.isArray(input.corners) ||
    input.corners.length !== face.vertices.length
  )
    throw new ModelDocumentError(
      'MODEL_EXTRUDE_CORNERS',
      '/corners',
      'Name each face corner exactly once.',
    );
  const ids = new Set(
    [...mesh.vertices, ...mesh.edges, ...mesh.faces].map((item) => item.id),
  );
  const corners = new Map<string, ExtrudeCorner>();
  for (const corner of input.corners) {
    if (
      !corner ||
      typeof corner !== 'object' ||
      Object.keys(corner).sort().join(',') !==
        'sideFaceId,sourceVertexId,topEdgeId,vertexId,verticalEdgeId' ||
      !face.vertices.includes(corner.sourceVertexId) ||
      corners.has(corner.sourceVertexId)
    )
      throw new ModelDocumentError(
        'MODEL_EXTRUDE_CORNERS',
        '/corners',
        'Unknown or duplicate face corner.',
      );
    for (const id of [
      corner.vertexId,
      corner.verticalEdgeId,
      corner.topEdgeId,
      corner.sideFaceId,
    ]) {
      if (
        typeof id !== 'string' ||
        id.length > 160 ||
        !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(id) ||
        ids.has(id)
      )
        throw new ModelDocumentError(
          'MODEL_TOPOLOGY_ID',
          '/corners',
          'New topology IDs must be valid, distinct and unused.',
        );
      ids.add(id);
    }
    corners.set(corner.sourceVertexId, corner);
  }
  const positions = new Map(
    mesh.vertices.map((vertex) => [vertex.id, vertex.position]),
  );
  const oldVertices = [...face.vertices],
    oldEdges = [...face.edges];
  oldVertices.forEach((id, index) => {
    const current = corners.get(id)!,
      next = corners.get(oldVertices[(index + 1) % oldVertices.length])!;
    mesh.vertices.push({
      id: current.vertexId,
      position: positions
        .get(id)!
        .map((n, axis) => n + input.offset[axis]) as Vector3,
    });
    mesh.edges.push(
      { id: current.verticalEdgeId, vertices: [id, current.vertexId] },
      { id: current.topEdgeId, vertices: [current.vertexId, next.vertexId] },
    );
    mesh.faces.push({
      id: current.sideFaceId,
      vertices: [id, next.sourceVertexId, next.vertexId, current.vertexId],
      edges: [
        oldEdges[index],
        next.verticalEdgeId,
        current.topEdgeId,
        current.verticalEdgeId,
      ],
    });
  });
  face.vertices = oldVertices.map((id) => corners.get(id)!.vertexId);
  face.edges = oldVertices.map((id) => corners.get(id)!.topEdgeId);
  return validateControlMesh(mesh);
}

/** The old edge is retired; callers address both replacements with explicit semantic IDs. */
export function splitControlEdge(
  source: ControlMesh,
  input: {
    edgeId: string;
    vertexId: string;
    firstEdgeId: string;
    secondEdgeId: string;
    fraction: number;
  },
): {
  mesh: ControlMesh;
  retired: string[];
  replacements: Record<string, string[]>;
} {
  const mesh = validateControlMesh(source);
  const edge = mesh.edges.find((edge) => edge.id === input.edgeId);
  if (!edge)
    throw new ModelDocumentError(
      'MODEL_EDGE_MISSING',
      '/edgeId',
      'Edge not found.',
    );
  if (
    typeof input.fraction !== 'number' ||
    !Number.isFinite(input.fraction) ||
    input.fraction <= 0 ||
    input.fraction >= 1
  )
    throw new ModelDocumentError(
      'MODEL_EDGE_FRACTION',
      '/fraction',
      'Split fraction must be strictly between zero and one.',
    );
  const ids = new Set(
    [...mesh.vertices, ...mesh.edges, ...mesh.faces].map((item) => item.id),
  );
  for (const id of [input.vertexId, input.firstEdgeId, input.secondEdgeId]) {
    if (
      typeof id !== 'string' ||
      id.length > 160 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(id) ||
      ids.has(id)
    )
      throw new ModelDocumentError(
        'MODEL_TOPOLOGY_ID',
        '/ids',
        'New topology IDs must be valid, distinct and unused.',
      );
    ids.add(id);
  }
  const [from, to] = edge.vertices;
  const a = mesh.vertices.find((v) => v.id === from)!.position;
  const b = mesh.vertices.find((v) => v.id === to)!.position;
  mesh.vertices.push({
    id: input.vertexId,
    position: a.map((v, i) => v + (b[i] - v) * input.fraction) as Vector3,
  });
  mesh.edges = mesh.edges.filter((item) => item.id !== edge.id);
  mesh.edges.push(
    { id: input.firstEdgeId, vertices: [from, input.vertexId] },
    { id: input.secondEdgeId, vertices: [input.vertexId, to] },
  );
  for (const face of mesh.faces) {
    const index = face.edges.indexOf(edge.id);
    if (index < 0) continue;
    const forward = face.vertices[index] === from;
    face.vertices.splice(index + 1, 0, input.vertexId);
    face.edges.splice(
      index,
      1,
      ...(forward
        ? [input.firstEdgeId, input.secondEdgeId]
        : [input.secondEdgeId, input.firstEdgeId]),
    );
  }
  return {
    mesh: validateControlMesh(mesh),
    retired: [edge.id],
    replacements: { [edge.id]: [input.firstEdgeId, input.secondEdgeId] },
  };
}
