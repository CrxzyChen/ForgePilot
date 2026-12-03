import { createHash } from 'node:crypto';
import { CONTROL_MESH_LIMITS, validateControlMesh, type ControlMesh } from '../model/control-mesh.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

/** Convert semantic triangles without welding, splitting or moving weighted vertices. */
export function animationControlMesh(
  partId: string,
  positions: ReadonlyMap<string, AnimationVector3>,
  triangles: readonly [string, string, string][],
): ControlMesh {
  if (
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(partId) ||
    partId.length > 160 ||
    positions.size > CONTROL_MESH_LIMITS.vertices ||
    triangles.length > CONTROL_MESH_LIMITS.faces
  )
    throw new ModelDocumentError(
      'ANIMATION_CONTROL_MESH_INVALID',
      '/geometry',
      'Invalid part identity or editable mesh budget exceeded.',
    );
  const identity = (kind: string, values: string[]) =>
    `${kind}:${createHash('sha256')
      .update(JSON.stringify([partId, ...values]))
      .digest('hex')}`;
  const edges = new Map<string, ControlMesh['edges'][number]>();
  const faces: ControlMesh['faces'] = [];
  for (const triangle of triangles) {
    const rotations = [
      triangle,
      [triangle[1], triangle[2], triangle[0]],
      [triangle[2], triangle[0], triangle[1]],
    ];
    rotations.sort((a, b) =>
      JSON.stringify(a) < JSON.stringify(b)
        ? -1
        : JSON.stringify(a) > JSON.stringify(b)
          ? 1
          : 0,
    );
    const vertices = rotations[0];
    const faceEdges = vertices.map((vertex, i) => {
      const next = vertices[(i + 1) % 3];
      const pair: [string, string] =
        vertex < next ? [vertex, next] : [next, vertex];
      const id = identity('edge', pair);
      if (!edges.has(id)) edges.set(id, { id, vertices: pair });
      return id;
    });
    faces.push({
      id: identity('face', vertices),
      vertices: [...vertices],
      edges: faceEdges,
    });
  }
  return validateControlMesh({
    schemaVersion: '1.0.0',
    vertices: [...positions].map(([id, position]) => ({
      id,
      position: [...position],
    })),
    edges: [...edges.values()],
    faces,
  });
}
