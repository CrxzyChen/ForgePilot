import assert from 'node:assert/strict';
import { readAnimationGltfBindings } from '../studio/animation/animation-gltf-bindings.ts';
import { animationIdentity, animationWorldMatrices, multiplyAnimationMatrices, transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import type { AnimationSkeleton } from '../studio/contracts/animation-source.ts';

const skeleton: AnimationSkeleton = {
  id: 'skeleton:bind',
  bones: [
    {
      id: 'bone:root',
      parentId: null,
      pose: {
        translation: [2, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const matrix = animationIdentity();
matrix[12] = -1;
const bytes = new Uint8Array(128);
[...matrix, ...animationIdentity()].forEach((value, index) =>
  new DataView(bytes.buffer).setFloat32(index * 4, value, true),
);
const document = {
  skins: [{ joints: [0], inverseBindMatrices: 0 }],
  buffers: [{ byteLength: 128 }],
  bufferViews: [{ buffer: 0, byteLength: 128 }],
  accessors: [{ type: 'MAT4', componentType: 5126, count: 2, bufferView: 0 }],
};
const input = {
  document,
  buffers: [bytes],
  skinIndex: 0,
  jointIds: ['bone:root'],
  skeleton,
};
const result = readAnimationGltfBindings(input);
assert.deepEqual(result.bindings[0].inverseBindMatrix, matrix);
assert.deepEqual(result.defaultPoseMismatchBoneIds, ['bone:root']);
assert.equal(result.implicitIdentity, false);
const palette = multiplyAnimationMatrices(
  animationWorldMatrices(skeleton.bones).get('bone:root')!,
  result.bindings[0].inverseBindMatrix,
);
assert.deepEqual(
  transformAnimationPoint(palette, [3, 0, 0]),
  [4, 0, 0],
  'Default node translation 2 and inverse bind translation -1 must not cancel.',
);
const implicit = readAnimationGltfBindings({
  ...input,
  document: { skins: [{ joints: [0] }] },
});
assert.equal(implicit.implicitIdentity, true);
assert.deepEqual(implicit.bindings[0].inverseBindMatrix, animationIdentity());
assert.deepEqual(implicit.defaultPoseMismatchBoneIds, ['bone:root']);
const matching = structuredClone(input);
new DataView(matching.buffers[0].buffer).setFloat32(48, -2, true);
assert.deepEqual(
  readAnimationGltfBindings(matching).defaultPoseMismatchBoneIds,
  [],
);
// Concrete regression demonstrating why v1 cannot represent all valid glTF bindings.
const source = {
  schemaVersion: '1.0.0',
  animationId: 'animation:binding-proof',
  ticksPerSecond: 60,
  nodes: [],
  skeletons: [skeleton],
  clips: [],
  skins: [
    {
      id: 'skin:test',
      skeletonId: skeleton.id,
      meshResourceId: 'model:test',
      meshPartId: 'part:test',
      bindMatrix: animationIdentity(),
      bindings: result.bindings,
      vertices: [
        {
          vertexId: 'vertex:test',
          influences: [{ boneId: 'bone:root', weight: 1 }],
        },
      ],
    },
  ],
};
assert.throws(
  () => parseAnimationSource(JSON.stringify(source)),
  /inverse|bind/iu,
);
assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
let rejected = 0;
function reject(mutate: (copy: typeof input) => void) {
  const copy = structuredClone(input);
  mutate(copy);
  assert.throws(() => readAnimationGltfBindings(copy));
  rejected++;
}
reject((copy) => {
  copy.skinIndex = 99;
});
reject((copy) => {
  copy.jointIds = [];
});
reject((copy) => {
  copy.jointIds = ['bone:missing'];
});
reject((copy) => {
  new DataView(copy.buffers[0].buffer).setFloat32(12, 1, true);
});
reject((copy) => {
  new DataView(copy.buffers[0].buffer).setFloat32(0, 0, true);
});
console.log(
  `PASS P48 inverse bind preservation, extra matrices, implicit identity, default-pose mismatch proof and ${rejected} invalid inputs. v1 general glTF compatibility requires explicit protocol evolution.`,
);
