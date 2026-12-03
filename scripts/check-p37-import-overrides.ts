import assert from 'node:assert/strict';
import { applyImportOverrides, type ImportedDocument } from '../studio/model/model-import-overrides.ts';
import { composeModelMatrix } from '../studio/model/model-geometry.ts';
const identity = composeModelMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
const source: ImportedDocument = {
  nodes: [
    {
      id: 'part:child',
      parentId: 'part:root',
      name: 'child',
      localMatrix: composeModelMatrix([1, 0, 0], [0, 0, 0, 1], [1, 1, 1]),
      worldMatrix: identity,
    },
    {
      id: 'part:root',
      parentId: null,
      name: 'root',
      localMatrix: identity,
      worldMatrix: identity,
    },
  ],
  meshes: [],
  materials: [
    {
      id: 'material:red',
      name: 'red',
      baseColor: [1, 0, 0, 1],
      doubleSided: false,
      alphaMode: 'OPAQUE',
      metallicFactor: 0,
      roughnessFactor: 1,
      baseColorTexture: null,
    },
  ],
};
const before = structuredClone(source);
const transform = {
  kind: 'node.transform',
  id: 'part:root',
  translation: [3, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [2, 2, 2],
};
const result = applyImportOverrides(source, [transform]);
assert.deepEqual(result.nodes[0].worldMatrix.slice(12, 15), [5, 0, 0]);
assert.deepEqual(source, before);
const mirrored = applyImportOverrides(source, [
  { ...transform, scale: [-2, 2, 2] },
]);
assert.deepEqual(mirrored.nodes[0].worldMatrix.slice(12, 15), [1, 0, 0]);
assert.equal(mirrored.nodes[1].localMatrix[0], -2);
for (const operation of [
  { ...transform, rotation: [0, 0, 0, 2] },
  { ...transform, scale: [0, 1, 1] },
  { ...transform, translation: [NaN, 0, 0] },
  { ...transform, scale: [-1e7, 1, 1] },
  { kind: 'node.rename', id: 'part:root', value: '   ' },
  { kind: 'node.rename', id: 'part:root', value: 'x', unexpected: true },
  { kind: 'material.color', id: 'material:red', value: [1, 0, 0, 0.5] },
  { kind: 'eval', id: 'part:root', value: 'anything' },
])
  assert.throws(() => applyImportOverrides(source, [operation]));
assert.throws(
  () =>
    applyImportOverrides(
      source,
      Array.from({ length: 1025 }, () => transform),
    ),
  /1024/,
);
assert.deepEqual(source, before);
console.log(
  'PASS imported overlay matrix hierarchy, pure source preservation and strict operation validation.',
);
