import { readStaticGltfAccessor } from './model-gltf-accessor.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Pure internal triangle decoder; caller owns scene/material identity and aggregate budgets. */
export function readStaticGltfPrimitive(
  document: Record<string, unknown>,
  buffers: readonly Uint8Array[],
  input: unknown,
  options: {
    missingNormals: 'reject' | 'generate-flat';
    dropTangents?: boolean;
    /** Internal normal-map path: keep authored glTF tangent frames without regeneration. */
    preserveTangents?: boolean;
  } = {
    missingNormals: 'reject',
  },
) {
  const fail = (message: string, unsupported = false): never => {
    throw new ModelDocumentError(
      unsupported
        ? 'MODEL_GLTF_PRIMITIVE_UNSUPPORTED'
        : 'MODEL_GLTF_PRIMITIVE_INVALID',
      '/primitive',
      message,
    );
  };
  if (!input || typeof input !== 'object' || Array.isArray(input))
    fail('Expected a primitive object.');
  const primitive = input as Record<string, unknown>;
  if (
    (primitive.mode === undefined ? 4 : primitive.mode) !== 4 ||
    primitive.targets !== undefined ||
    primitive.extensions !== undefined
  )
    fail('Only core static TRIANGLES primitives are supported.', true);
  const attributes = primitive.attributes;
  if (
    !attributes ||
    typeof attributes !== 'object' ||
    Array.isArray(attributes)
  )
    fail('Expected primitive attributes.');
  const attrs = attributes as Record<string, unknown>;
  if (options.dropTangents && options.preserveTangents)
    fail('Cannot both drop and preserve authored tangents.');
  if (
    Object.keys(attrs).some(
      (key) =>
        ![
          'POSITION',
          'NORMAL',
          'TEXCOORD_0',
          ...(options.dropTangents || options.preserveTangents
            ? ['TANGENT']
            : []),
        ].includes(key),
    )
  )
    fail(
      'Extra vertex attributes require an explicit compatibility conversion.',
      true,
    );
  if (!['reject', 'generate-flat'].includes(options.missingNormals))
    fail('Invalid missing-normal policy.');
  const position = readStaticGltfAccessor(
    document,
    buffers,
    attrs.POSITION,
    'position',
  );
  let authoredTangents: number[] | null = null;
  if (attrs.TANGENT !== undefined) {
    const tangent = readStaticGltfAccessor(
      document,
      buffers,
      attrs.TANGENT,
      'tangent',
    );
    if (tangent.count !== position.count)
      fail('TANGENT count does not match POSITION.');
    for (let i = 0; i < tangent.values.length; i += 4)
      if (
        Math.abs(
          Math.hypot(
            tangent.values[i],
            tangent.values[i + 1],
            tangent.values[i + 2],
          ) - 1,
        ) > 0.0001 ||
        ![-1, 1].includes(tangent.values[i + 3])
      )
        fail('TANGENT must contain unit directions and signed handedness.');
    if (options.preserveTangents) authoredTangents = tangent.values;
  }
  const normal =
    attrs.NORMAL === undefined
      ? null
      : readStaticGltfAccessor(document, buffers, attrs.NORMAL, 'normal');
  const uv =
    attrs.TEXCOORD_0 === undefined
      ? null
      : readStaticGltfAccessor(document, buffers, attrs.TEXCOORD_0, 'uv0');
  if (
    (normal && normal.count !== position.count) ||
    (uv && uv.count !== position.count)
  )
    fail('Vertex attribute counts do not match POSITION.');
  if (authoredTangents) {
    if (!normal || !uv)
      fail(
        'Preserving authored tangents requires authored NORMAL and TEXCOORD_0.',
      );
    const normalValues = normal!.values;
    for (let vertex = 0; vertex < position.count; vertex++) {
      const t = vertex * 4,
        n = vertex * 3;
      if (
        Math.abs(
          authoredTangents[t] * normalValues[n] +
            authoredTangents[t + 1] * normalValues[n + 1] +
            authoredTangents[t + 2] * normalValues[n + 2],
        ) > 1e-4
      )
        fail('Authored TANGENT must be orthogonal to NORMAL.');
    }
  }
  let indices =
    primitive.indices === undefined
      ? Array.from({ length: position.count }, (_, i) => i)
      : readStaticGltfAccessor(document, buffers, primitive.indices, 'indices')
          .values;
  if (
    !indices.length ||
    indices.length % 3 ||
    indices.length / 3 > 100000 ||
    indices.some((index) => index >= position.count)
  )
    fail('Triangle index count or reference is out of bounds.');
  let positions = position.values,
    normals = normal?.values ?? null,
    uvs = uv?.values ?? null;
  if (normals) {
    for (let i = 0; i < normals.length; i += 3)
      if (
        Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) >
        0.0001
      )
        fail('NORMAL must contain unit vectors.');
  } else {
    if (options.missingNormals !== 'generate-flat')
      fail('Normals are absent; select generate-flat explicitly.', true);
    const flatPositions: number[] = [],
      flatNormals: number[] = [],
      flatUvs: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3;
      const ux = positions[b] - positions[a],
        uy = positions[b + 1] - positions[a + 1],
        uz = positions[b + 2] - positions[a + 2];
      const vx = positions[c] - positions[a],
        vy = positions[c + 1] - positions[a + 1],
        vz = positions[c + 2] - positions[a + 2];
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      const length = Math.hypot(nx, ny, nz);
      if (!Number.isFinite(length) || length === 0)
        fail('Cannot generate a normal for a degenerate triangle.');
      for (const index of indices.slice(i, i + 3)) {
        flatPositions.push(
          positions[index * 3],
          positions[index * 3 + 1],
          positions[index * 3 + 2],
        );
        flatNormals.push(nx / length, ny / length, nz / length);
        if (uvs) flatUvs.push(uvs[index * 2], uvs[index * 2 + 1]);
      }
    }
    positions = flatPositions;
    normals = flatNormals;
    uvs = uvs ? flatUvs : null;
    indices = Array.from({ length: indices.length }, (_, i) => i);
  }
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  return {
    positions,
    normals,
    uvs,
    ...(authoredTangents ? { tangents: authoredTangents } : {}),
    indices,
    bounds: { min, max },
    triangleCount: indices.length / 3,
    conversions: [
      ...(normal ? [] : ['GENERATED_FLAT_NORMALS']),
      ...(attrs.TANGENT !== undefined && !options.preserveTangents
        ? ['DROPPED_TANGENTS_FOR_BASE_COLOR']
        : []),
    ],
  };
}
