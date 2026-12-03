import { createHash } from 'node:crypto';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { animationPoseMatrix, animationWorldMatrices } from '../engine-math/animation-math.ts';
import type { AnimationNode, AnimationPose, AnimationSkeleton, AnimationTrack } from '../contracts/animation-source.ts';

/** Internal source topology. Every returned authoring identity comes from semantic maps. */
export function readAnimationGltfHierarchy(input: {
  document: Record<string, unknown>;
  nodeIds: ReadonlyMap<number, string>;
  skeletonIds: ReadonlyMap<number, string>;
}) {
  const { document, nodeIds, skeletonIds } = input;
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError(
      'ANIMATION_GLTF_HIERARCHY_INVALID',
      path,
      message,
    );
  };
  const table = (
    value: unknown,
    path: string,
    maximum: number,
  ): Record<string, unknown>[] => {
    if (
      !Array.isArray(value) ||
      value.length > maximum ||
      value.some(
        (item) => !item || typeof item !== 'object' || Array.isArray(item),
      )
    )
      return fail(path, 'Expected a bounded object table.');
    return value;
  };
  const sourceNodes = table(document.nodes, '/nodes', 4096);
  const sourceSkins = table(
    document.skins === undefined ? [] : document.skins,
    '/skins',
    128,
  );
  const index = (value: unknown, path: string): number => {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value >= sourceNodes.length
    )
      return fail(path, 'Invalid source node reference.');
    return value;
  };
  const usedIds = new Set<string>();
  const identity = (value: unknown, path: string): string => {
    if (
      typeof value !== 'string' ||
      value.length > 160 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value) ||
      usedIds.has(value)
    )
      return fail(path, 'Missing, invalid or duplicate semantic identity.');
    usedIds.add(value);
    return value;
  };
  const tuple = (
    value: unknown,
    fallback: number[],
    path: string,
  ): number[] => {
    if (value === undefined) return [...fallback];
    if (
      !Array.isArray(value) ||
      value.length !== fallback.length ||
      value.some(
        (item) =>
          typeof item !== 'number' ||
          !Number.isFinite(item) ||
          Math.abs(item) > 1e12,
      )
    )
      return fail(path, 'Invalid bounded transform tuple.');
    return [...value] as number[];
  };
  const parents = sourceNodes.map(() => -1);
  sourceNodes.forEach((node, parent) => {
    if (node.extensions !== undefined)
      fail(
        `/nodes/${parent}/extensions`,
        'Node extensions need explicit conversion.',
      );
    if (node.children === undefined) return;
    if (!Array.isArray(node.children) || node.children.length > 4096)
      fail(`/nodes/${parent}/children`, 'Invalid children table.');
    for (const value of node.children as unknown[]) {
      const child = index(value, `/nodes/${parent}/children`);
      if (parents[child] !== -1 || child === parent)
        fail(
          `/nodes/${parent}/children`,
          'Multiple parents, duplicate children or self-parenting.',
        );
      parents[child] = parent;
    }
  });
  const done = new Set<number>();
  for (let start = 0; start < sourceNodes.length; start++) {
    const chain = new Set<number>();
    let current = start;
    while (current !== -1 && !done.has(current)) {
      if (chain.has(current))
        fail(`/nodes/${current}/children`, 'Node hierarchy contains a cycle.');
      chain.add(current);
      current = parents[current];
    }
    for (const member of chain) done.add(member);
  }
  const ids = sourceNodes.map((_, i) =>
    identity(nodeIds.get(i), `/nodes/${i}/identity`),
  );
  const conversions: string[] = [];
  const nodes: AnimationNode[] = sourceNodes.map((node, i) => {
    const path = `/nodes/${i}`;
    let pose: AnimationPose;
    if (node.matrix !== undefined) {
      if (
        node.translation !== undefined ||
        node.rotation !== undefined ||
        node.scale !== undefined
      )
        fail(path, 'A node cannot combine matrix and TRS.');
      const values = tuple(node.matrix, Array(16).fill(0), `${path}/matrix`);
      if (
        values[3] !== 0 ||
        values[7] !== 0 ||
        values[11] !== 0 ||
        values[15] !== 1
      )
        fail(`${path}/matrix`, 'Matrix must be affine.');
      const determinant =
        values[0] * (values[5] * values[10] - values[9] * values[6]) -
        values[4] * (values[1] * values[10] - values[9] * values[2]) +
        values[8] * (values[1] * values[6] - values[5] * values[2]);
      const scale: AnimationPose['scale'] = [
        Math.hypot(...values.slice(0, 3)) * (determinant < 0 ? -1 : 1),
        Math.hypot(...values.slice(4, 7)),
        Math.hypot(...values.slice(8, 11)),
      ];
      if (scale.some((value) => Math.abs(value) < 1e-12))
        fail(`${path}/matrix`, 'Singular matrix cannot define a bind pose.');
      const m00 = values[0] / scale[0],
        m01 = values[4] / scale[1],
        m02 = values[8] / scale[2];
      const m10 = values[1] / scale[0],
        m11 = values[5] / scale[1],
        m12 = values[9] / scale[2];
      const m20 = values[2] / scale[0],
        m21 = values[6] / scale[1],
        m22 = values[10] / scale[2];
      const trace = m00 + m11 + m22;
      let rotation: AnimationPose['rotation'];
      if (trace > 0) {
        const s = Math.sqrt(trace + 1) * 2;
        rotation = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
      } else if (m00 > m11 && m00 > m22) {
        const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
        rotation = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
      } else if (m11 > m22) {
        const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
        rotation = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
      } else {
        const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
        rotation = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
      }
      pose = {
        translation: [values[12], values[13], values[14]],
        rotation,
        scale,
      };
      const recomposed = animationPoseMatrix(pose);
      if (
        recomposed.some(
          (value, at) =>
            !Number.isFinite(value) ||
            Math.abs(value - values[at]) >
              1e-6 * Math.max(1, Math.abs(values[at])),
        )
      )
        fail(
          `${path}/matrix`,
          'Matrix cannot be losslessly represented as TRS (shear or singular transform).',
        );
      conversions.push(`${path}:DECOMPOSED_MATRIX_TO_TRS`);
    } else {
      pose = {
        translation: tuple(
          node.translation,
          [0, 0, 0],
          `${path}/translation`,
        ) as AnimationPose['translation'],
        rotation: tuple(
          node.rotation,
          [0, 0, 0, 1],
          `${path}/rotation`,
        ) as AnimationPose['rotation'],
        scale: tuple(
          node.scale,
          [1, 1, 1],
          `${path}/scale`,
        ) as AnimationPose['scale'],
      };
    }
    if (
      pose.scale.some(
        (value) => !Number.isFinite(value) || Math.abs(value) < 1e-12,
      )
    )
      fail(`${path}/scale`, 'Bind scale must be nonzero.');
    const length = Math.hypot(...pose.rotation);
    if (!Number.isFinite(length) || Math.abs(length - 1) > 1e-4)
      fail(`${path}/rotation`, 'Node quaternion must be normalized.');
    if (length !== 1) {
      pose.rotation = pose.rotation.map(
        (value) => value / length,
      ) as AnimationPose['rotation'];
      conversions.push(`${path}:NORMALIZED_NODE_QUATERNION`);
    }
    return {
      id: ids[i],
      parentId: parents[i] === -1 ? null : ids[parents[i]],
      pose,
    };
  });
  const nodeTargets = new Map<number, AnimationTrack['target'][]>(
    nodes.map((node, i) => [i, [{ kind: 'node', id: node.id }]]),
  );
  const jointIds = new Map<number, string[]>();
  let boneCount = 0;
  const skeletons: AnimationSkeleton[] = sourceSkins.map((skin, skinIndex) => {
    const path = `/skins/${skinIndex}`;
    if (skin.extensions !== undefined)
      fail(`${path}/extensions`, 'Skin extensions need explicit conversion.');
    const id = identity(skeletonIds.get(skinIndex), `${path}/identity`);
    if (
      !Array.isArray(skin.joints) ||
      !skin.joints.length ||
      skin.joints.length > 1024
    )
      fail(`${path}/joints`, 'Expected a bounded nonempty joint table.');
    const joints = (skin.joints as unknown[]).map((value) =>
      index(value, `${path}/joints`),
    );
    if (new Set(joints).size !== joints.length)
      fail(`${path}/joints`, 'Duplicate joint.');
    const skeletonRoot =
      skin.skeleton === undefined
        ? undefined
        : index(skin.skeleton, `${path}/skeleton`);
    const closure = new Set<number>();
    for (const joint of joints) {
      let current = joint;
      let foundRoot = skeletonRoot === undefined;
      while (current !== -1) {
        if (current === skeletonRoot) foundRoot = true;
        closure.add(current);
        current = parents[current];
      }
      if (!foundRoot)
        fail(
          `${path}/skeleton`,
          'Declared skeleton root must be an ancestor of every joint.',
        );
    }
    boneCount += closure.size;
    if (closure.size > 1024 || boneCount > 16384)
      fail(path, 'Ancestor-preserving skeleton exceeds the bone budget.');
    const boneIds = new Map(
      [...closure].map((at) => [
        at,
        identity(
          `bone:${createHash('sha256')
            .update(JSON.stringify([id, ids[at]]))
            .digest('hex')}`,
          path,
        ),
      ]),
    );
    jointIds.set(
      skinIndex,
      joints.map((at) => boneIds.get(at)!),
    );
    const bones = [...closure].map((at) => {
      const boneId = boneIds.get(at)!;
      nodeTargets.get(at)!.push({ kind: 'bone', id: boneId });
      return {
        id: boneId,
        parentId: parents[at] === -1 ? null : boneIds.get(parents[at])!,
        pose: structuredClone(nodes[at].pose),
      };
    });
    return { id, bones };
  });
  return {
    nodes,
    skeletons,
    nodeTargets,
    jointIds,
    conversions,
    worldMatrices: animationWorldMatrices(nodes),
  };
}
