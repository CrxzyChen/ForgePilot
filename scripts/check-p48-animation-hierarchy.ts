import assert from 'node:assert/strict';
import { readAnimationGltfHierarchy } from '../studio/animation/animation-gltf-hierarchy.ts';
import { animationPoseMatrix, animationWorldMatrices } from '../studio/engine-math/animation-math.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import type { AnimationPose } from '../studio/contracts/animation-source.ts';

const document: {
  nodes: Record<string, unknown>[];
  skins: Record<string, unknown>[];
} = {
  nodes: [
    { children: [1], translation: [10, 0, 0] },
    { children: [2], translation: [0, 2, 0] },
    { children: [3], translation: [0, 1, 0] },
    { translation: [0, 3, 0] },
  ],
  skins: [
    { joints: [1, 3], skeleton: 0 },
    { joints: [3], skeleton: 1 },
  ],
};
const input = {
  document,
  nodeIds: new Map(document.nodes.map((_, i) => [i, `node:source-${i}`])),
  skeletonIds: new Map([
    [0, 'skeleton:first'],
    [1, 'skeleton:second'],
  ]),
};
const result = readAnimationGltfHierarchy(input);
assert.equal(result.skeletons.length, 2);
assert.equal(result.skeletons[0].bones.length, 4);
assert.equal(
  result.nodeTargets.get(2)!.length,
  3,
  'Intermediate helper animates both skeletons and ordinary node.',
);
const worlds = animationWorldMatrices(result.skeletons[0].bones);
assert.deepEqual(
  worlds.get(result.jointIds.get(0)![1])!.slice(12, 15),
  [10, 6, 0],
);
assert.notEqual(result.jointIds.get(0)![1], result.jointIds.get(1)![0]);
parseAnimationSource(
  JSON.stringify({
    schemaVersion: '1.0.0',
    animationId: 'animation:hierarchy',
    ticksPerSecond: 60,
    nodes: result.nodes,
    skeletons: result.skeletons,
    skins: [],
    clips: [],
  }),
);
assert.deepEqual(readAnimationGltfHierarchy(input), result);

// Reordering source nodes preserves semantic bone IDs and composed transforms.
const order = [3, 1, 0, 2];
const newIndex = new Map(order.map((old, next) => [old, next]));
const reordered = {
  nodes: order.map((old) => ({
    ...document.nodes[old],
    ...(document.nodes[old].children
      ? {
          children: (document.nodes[old].children as number[]).map((child) =>
            newIndex.get(child)!,
          ),
        }
      : {}),
  })),
  skins: document.skins.map((skin) => ({
    joints: (skin.joints as number[]).map((joint) => newIndex.get(joint)!),
    skeleton: newIndex.get(skin.skeleton as number)!,
  })),
};
const remapped = readAnimationGltfHierarchy({
  ...input,
  document: reordered,
  nodeIds: new Map(order.map((old, next) => [next, input.nodeIds.get(old)!])),
});
assert.deepEqual(remapped.jointIds, result.jointIds);
assert.deepEqual(
  animationWorldMatrices(remapped.skeletons[0].bones).get(
    result.jointIds.get(0)![1],
  ),
  worlds.get(result.jointIds.get(0)![1]),
);

for (const rotation of [
  [0, 0, 0, 1],
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [0, 0, Math.SQRT1_2, Math.SQRT1_2],
] as AnimationPose['rotation'][]) {
  const pose: AnimationPose = {
    translation: [3, -2, 7],
    rotation,
    scale: [-2, 3, 4],
  };
  const matrix = animationPoseMatrix(pose);
  const imported = readAnimationGltfHierarchy({
    document: { nodes: [{ matrix }] },
    nodeIds: new Map([[0, 'node:matrix']]),
    skeletonIds: new Map(),
  });
  animationPoseMatrix(imported.nodes[0].pose).forEach((value, i) =>
    assert.ok(Math.abs(value - matrix[i]) < 1e-10),
  );
  assert.ok(imported.conversions.includes('/nodes/0:DECOMPOSED_MATRIX_TO_TRS'));
}
let rejected = 0;
function reject(mutate: (copy: typeof document) => void) {
  const copy = structuredClone(document);
  mutate(copy);
  assert.throws(() => readAnimationGltfHierarchy({ ...input, document: copy }));
  rejected++;
}
reject((d) => {
  d.nodes[3].children = [0];
});
reject((d) => {
  d.nodes[0].children = [1, 1];
});
reject((d) => {
  d.nodes[0].children = [99];
});
reject((d) => {
  d.skins[0].joints = [1, 1];
});
reject((d) => {
  d.skins[0].skeleton = 3;
});
reject((d) => {
  d.nodes[0].scale = [0, 1, 1];
});
reject((d) => {
  d.nodes[0].rotation = [0, 0, 0, 0];
});
reject((d) => {
  d.nodes[0].matrix = [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  delete d.nodes[0].translation;
});
reject((d) => {
  d.nodes[0].extensions = {};
});
assert.throws(() =>
  readAnimationGltfHierarchy({ ...input, nodeIds: new Map() }),
);
console.log(
  `PASS P48 hierarchy: ancestor/helper preservation, multiple skins, semantic remapping, source validation, reflected TRS decomposition and ${rejected + 1} invalid inputs.`,
);
