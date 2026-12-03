import { modelContentHash } from './model-content-hash.ts';
import type { ControlMesh } from './control-mesh.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export type ControlFrames = {
  schemaVersion: '1.0.0';
  meshHash: string;
  faces: {
    faceId: string;
    corners: {
      vertexId: string;
      normal: [number, number, number];
      tangent?: [number, number, number, number];
    }[];
  }[];
};
export function controlFrameMeshHash(mesh: ControlMesh): string {
  const sorted = <T extends { id: string }>(items: T[]) =>
    [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return modelContentHash(
    JSON.stringify({
      vertices: sorted(mesh.vertices).map((v) => [v.id, v.position]),
      edges: sorted(mesh.edges).map((e) => [e.id, e.vertices]),
      faces: sorted(mesh.faces).map((f) => [f.id, f.vertices, f.edges]),
    }),
  );
}
/** Complete face-corner frames, tied to geometry so edits cannot silently keep stale normals. */
export function validateControlFrames(
  mesh: ControlMesh,
  value: unknown,
): ControlFrames {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('CONTROL_MESH_FRAMES_INVALID', path, message);
  };
  const object = (
    value: unknown,
    keys: string[],
    path: string,
  ): Record<string, unknown> => {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).some((key) => !keys.includes(key))
    )
      return fail(path, 'Invalid frame object or field.');
    return value as Record<string, unknown>;
  };
  const root = object(value, ['schemaVersion', 'meshHash', 'faces'], '/frames');
  if (
    root.schemaVersion !== '1.0.0' ||
    root.meshHash !== controlFrameMeshHash(mesh)
  )
    fail(
      '/frames/meshHash',
      'Unsupported frame version or stale geometry fingerprint.',
    );
  if (!Array.isArray(root.faces) || root.faces.length !== mesh.faces.length)
    return fail('/frames/faces', 'Frames must cover every face.');
  const faces = new Map(mesh.faces.map((face) => [face.id, face]));
  let withTangents = 0,
    corners = 0;
  for (const item of root.faces) {
    const row = object(item, ['faceId', 'corners'], '/frames/faces');
    const face = faces.get(row.faceId as string);
    if (
      !face ||
      !Array.isArray(row.corners) ||
      row.corners.length !== face.vertices.length
    )
      return fail('/frames/faces', 'Missing, duplicate or incomplete face.');
    faces.delete(face.id);
    const vertices = new Set(face.vertices);
    for (const item of row.corners) {
      const corner = object(
        item,
        ['vertexId', 'normal', 'tangent'],
        '/frames/corners',
      );
      if (!vertices.delete(corner.vertexId as string))
        fail('/frames/corners/vertexId', 'Unknown or duplicate face corner.');
      const vector = (
        value: unknown,
        width: number,
        path: string,
      ): number[] => {
        if (
          !Array.isArray(value) ||
          value.length !== width ||
          value.some((n) => typeof n !== 'number' || !Number.isFinite(n))
        )
          return fail(path, 'Invalid finite vector.');
        if (Math.abs(Math.hypot(value[0], value[1], value[2]) - 1) > 1e-4)
          fail(path, 'Direction must have unit length.');
        return value;
      };
      const normal = vector(corner.normal, 3, '/frames/corners/normal');
      if (corner.tangent !== undefined) {
        const tangent = vector(corner.tangent, 4, '/frames/corners/tangent');
        if (
          ![1, -1].includes(tangent[3]) ||
          Math.abs(normal.reduce((sum, n, i) => sum + n * tangent[i], 0)) > 1e-4
        )
          fail(
            '/frames/corners/tangent',
            'Tangent must be orthogonal with signed handedness.',
          );
        withTangents++;
      }
      corners++;
    }
  }
  if (withTangents && withTangents !== corners)
    fail('/frames', 'Tangents must cover all corners or none.');
  return value as ControlFrames;
}
