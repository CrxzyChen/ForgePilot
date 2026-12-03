import assert from 'node:assert/strict';
import { readAnimationGltfWeights } from '../studio/animation/animation-gltf-weights.ts';

const bytes = new Uint8Array(40);
bytes.set([0, 1, 0, 0, 0, 1, 0, 0], 0);
const view = new DataView(bytes.buffer);
[0.25, 0.25, 0, 0, 0, 1, 0, 0].forEach((weight, i) =>
  view.setFloat32(8 + i * 4, weight, true),
);
const document = {
  buffers: [{ byteLength: bytes.length }],
  bufferViews: [
    { buffer: 0, byteLength: 8 },
    { buffer: 0, byteOffset: 8, byteLength: 32 },
  ],
  accessors: [
    { bufferView: 0, componentType: 5121, type: 'VEC4', count: 2 },
    { bufferView: 1, componentType: 5126, type: 'VEC4', count: 2 },
  ],
};
const input = {
  document,
  buffers: [bytes],
  attributes: { JOINTS_0: 0, WEIGHTS_0: 1 } as Record<string, unknown>,
  jointIds: ['bone:root', 'bone:arm'],
  vertexIds: ['vertex:low', 'vertex:high'],
};
const result = readAnimationGltfWeights(input);
assert.deepEqual(result.vertices, [
  {
    vertexId: 'vertex:low',
    influences: [
      { boneId: 'bone:arm', weight: 0.5 },
      { boneId: 'bone:root', weight: 0.5 },
    ],
  },
  { vertexId: 'vertex:high', influences: [{ boneId: 'bone:arm', weight: 1 }] },
]);
assert.deepEqual(result.normalizedVertexIds, ['vertex:low']);
assert.deepEqual(result.mergedVertexIds, []);
const doubled = readAnimationGltfWeights({
  ...input,
  attributes: { ...input.attributes, JOINTS_1: 0, WEIGHTS_1: 1 },
});
assert.deepEqual(doubled.vertices, result.vertices);
assert.deepEqual(doubled.mergedVertexIds, input.vertexIds);
assert.deepEqual(doubled.normalizedVertexIds, ['vertex:high']);
assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
// Quantized unsigned weights are normalized together, never per attribute set.
const quantized = new Uint8Array([0, 1, 0, 0, 128, 126, 0, 0]);
const quantizedDoc = {
  buffers: [{ byteLength: 8 }],
  bufferViews: [{ buffer: 0, byteLength: 8, byteStride: 8 }],
  accessors: [
    { bufferView: 0, componentType: 5121, type: 'VEC4', count: 1 },
    {
      bufferView: 0,
      byteOffset: 4,
      componentType: 5121,
      normalized: true,
      type: 'VEC4',
      count: 1,
    },
  ],
};
const q = readAnimationGltfWeights({
  ...input,
  document: quantizedDoc,
  buffers: [quantized],
  vertexIds: ['vertex:one'],
});
assert.ok(Math.abs(q.vertices[0].influences[0].weight - 126 / 254) < 1e-15);
assert.deepEqual(q.normalizedVertexIds, ['vertex:one']);
let rejected = 0;
function reject(change: (copy: typeof input) => void) {
  const copy = structuredClone(input);
  change(copy);
  assert.throws(() => readAnimationGltfWeights(copy));
  rejected++;
}
reject((copy) => {
  copy.vertexIds.pop();
});
reject((copy) => {
  copy.vertexIds[1] = copy.vertexIds[0];
});
reject((copy) => {
  copy.jointIds[1] = copy.jointIds[0];
});
reject((copy) => {
  delete copy.attributes.WEIGHTS_0;
});
reject((copy) => {
  copy.attributes.JOINTS_1 = 0;
});
reject((copy) => {
  copy.attributes.JOINTS_2 = 0;
});
reject((copy) => {
  copy.buffers[0][3] = 99;
});
reject((copy) => {
  copy.buffers[0].fill(0, 8, 24);
});
assert.deepEqual(readAnimationGltfWeights(input), result);
console.log(
  `PASS P48 weights: semantic vertices/bones, two attribute sets, duplicate merge, joint normalization, quantized/interleaved input and ${rejected} rejected inputs.`,
);
