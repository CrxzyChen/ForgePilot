import { ModelDocumentError } from '../contracts/model-error.ts';
import { readAnimationGltfAccessor } from './animation-gltf-accessor.ts';
import type { AnimationSkin } from '../contracts/animation-source.ts';

/** Pure adapter. Vertex IDs follow the source vertex order, before geometry expansion. */
export function readAnimationGltfWeights(input: {
  document: Record<string, unknown>;
  buffers: readonly Uint8Array[];
  attributes: Record<string, unknown>;
  jointIds: readonly string[];
  vertexIds: readonly string[];
}): {
  vertices: AnimationSkin['vertices'];
  normalizedVertexIds: string[];
  mergedVertexIds: string[];
} {
  const { document, buffers, attributes, jointIds, vertexIds } = input;
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError(
      'ANIMATION_GLTF_WEIGHTS_INVALID',
      path,
      message,
    );
  };
  const semantic = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u;
  const validateIds = (
    ids: readonly string[],
    maximum: number,
    path: string,
  ) => {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > maximum ||
      ids.some(
        (id) => typeof id !== 'string' || id.length > 160 || !semantic.test(id),
      ) ||
      new Set(ids).size !== ids.length
    )
      fail(path, 'Expected bounded, unique semantic identities.');
  };
  validateIds(jointIds, 1024, '/jointMapping');
  validateIds(vertexIds, 1000000, '/vertexMapping');
  if (
    !attributes ||
    typeof attributes !== 'object' ||
    Array.isArray(attributes)
  )
    fail('/attributes', 'Expected primitive attributes.');
  for (const name of Object.keys(attributes)) {
    if (
      (name.startsWith('JOINTS_') || name.startsWith('WEIGHTS_')) &&
      !['JOINTS_0', 'JOINTS_1', 'WEIGHTS_0', 'WEIGHTS_1'].includes(name)
    )
      fail(
        `/attributes/${name}`,
        'More than eight source influences requires an explicit reduction; no weights are discarded.',
      );
  }
  if (attributes.JOINTS_0 === undefined || attributes.WEIGHTS_0 === undefined)
    fail('/attributes', 'A skinned primitive requires JOINTS_0 and WEIGHTS_0.');
  const hasSecond =
    attributes.JOINTS_1 !== undefined || attributes.WEIGHTS_1 !== undefined;
  if (
    hasSecond &&
    (attributes.JOINTS_1 === undefined || attributes.WEIGHTS_1 === undefined)
  )
    fail(
      '/attributes',
      'Second joint and weight attributes must appear together.',
    );
  const sets = (hasSecond ? [0, 1] : [0]).map((set) => {
    const joints = readAnimationGltfAccessor(
      document,
      buffers,
      attributes[`JOINTS_${set}`],
      'joints',
    );
    const weights = readAnimationGltfAccessor(
      document,
      buffers,
      attributes[`WEIGHTS_${set}`],
      'weights',
    );
    if (joints.count !== vertexIds.length || weights.count !== vertexIds.length)
      fail(
        `/attributes/JOINTS_${set}`,
        'Joint/weight counts must match the source vertex identity mapping.',
      );
    return { joints: joints.values, weights: weights.values };
  });
  const normalizedVertexIds: string[] = [],
    mergedVertexIds: string[] = [];
  const vertices = vertexIds.map((vertexId, vertexIndex) => {
    const influences = new Map<string, number>();
    let merged = false;
    for (const set of sets) {
      for (let column = 0; column < 4; column++) {
        const at = vertexIndex * 4 + column;
        const jointIndex = set.joints[at],
          weight = set.weights[at];
        // Even zero-weight entries must not contain invalid source references.
        if (jointIndex >= jointIds.length)
          fail(
            `/vertices/${vertexId}`,
            'Joint index is outside the skin joint table.',
          );
        if (weight === 0) continue;
        const boneId = jointIds[jointIndex];
        if (influences.has(boneId)) merged = true;
        influences.set(boneId, (influences.get(boneId) ?? 0) + weight);
      }
    }
    const total = [...influences.values()].reduce(
      (sum, value) => sum + value,
      0,
    );
    if (!Number.isFinite(total) || total <= 0)
      fail(`/vertices/${vertexId}`, 'Vertex has no positive skin influence.');
    if (total !== 1) normalizedVertexIds.push(vertexId);
    if (merged) mergedVertexIds.push(vertexId);
    return {
      vertexId,
      influences: [...influences]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([boneId, weight]) => ({ boneId, weight: weight / total })),
    };
  });
  return { vertices, normalizedVertexIds, mergedVertexIds };
}
