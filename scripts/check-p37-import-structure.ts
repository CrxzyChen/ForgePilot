import assert from 'node:assert/strict';
import { applyImportOverrides, type ImportedDocument } from '../studio/model/model-import-overrides.ts';
import { importedSourceEditIds } from '../studio/model/model-import-structure.ts';
import { composeModelMatrix } from '../studio/model/model-geometry.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';

const matrix = (x: number) =>
  composeModelMatrix([x, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
const source: ImportedDocument = {
  nodes: [
    {
      id: 'part:root',
      name: 'root',
      parentId: null,
      localMatrix: matrix(2),
      worldMatrix: matrix(2),
    },
    {
      id: 'part:child',
      name: 'child',
      parentId: 'part:root',
      localMatrix: matrix(3),
      worldMatrix: matrix(5),
    },
    {
      id: 'part:other',
      name: 'other',
      parentId: null,
      localMatrix: matrix(-1),
      worldMatrix: matrix(-1),
    },
  ],
  meshes: [],
  materials: [],
};
const before = structuredClone(source);
const duplicate = {
  kind: 'node.duplicate',
  id: 'part:root',
  value: {
    name: 'copy',
    ids: [
      { sourceId: 'part:root', id: 'part:copy' },
      { sourceId: 'part:child', id: 'part:copy-child' },
    ],
  },
};
const group = {
  kind: 'node.group',
  id: 'part:group',
  value: { name: 'group', children: ['part:copy-child', 'part:other'] },
};
const transform = {
  kind: 'node.transform',
  id: 'part:copy',
  translation: [10, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
};
const operations = [duplicate, transform, group];
const result = applyImportOverrides(source, operations);
assert.equal(result.nodes.length, 6);
assert.equal(
  result.nodes.find((n) => n.id === 'part:copy-child')!.parentId,
  'part:group',
);
assert.equal(
  result.nodes.find((n) => n.id === 'part:copy-child')!.worldMatrix[12],
  13,
);
assert.equal(
  result.nodes.find((n) => n.id === 'part:other')!.worldMatrix[12],
  -1,
);
assert.equal(
  result.nodes.find((n) => n.id === 'part:child')!.worldMatrix[12],
  5,
);
assert.deepEqual(result, applyImportOverrides(source, operations));
assert.deepEqual(source, before);
const meshed: ImportedDocument = {
  ...source,
  materials: [
    {
      id: 'material:white',
      name: 'White',
      baseColor: [1, 1, 1, 1],
      baseColorTexture: null,
      doubleSided: false,
      alphaMode: 'OPAQUE',
      metallicFactor: 0,
      roughnessFactor: 1,
    },
  ],
  meshes: [
    {
      partId: 'part:child',
      nodeId: 'part:child',
      parentId: 'part:root',
      materialId: 'material:white',
      geometry: {
        positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
        uvs: [0, 0, 1, 0, 0, 1],
        indices: [0, 1, 2],
        bounds: { min: [0, 0, 0], max: [1, 1, 0] },
        triangleCount: 1,
        conversions: [],
      },
    },
  ],
};
const derived = applyImportOverrides(meshed, operations);
const geometry = buildImportedGeometry('model:structure', derived).geometry;
assert.equal(geometry.triangleCount, 2);
assert.deepEqual(geometry.bounds, { min: [5, 0, 0], max: [14, 1, 0] });
assert.deepEqual(
  geometry.meshes.map((mesh) => mesh.partId),
  ['part:child', 'part:copy-child'],
);
assert.equal(
  buildImportedGeometry(
    'model:structure',
    applyImportOverrides(derived, [{ kind: 'node.delete', id: 'part:group' }]),
  ).geometry.triangleCount,
  1,
);
const large = structuredClone(meshed);
large.meshes[0].geometry.indices = Array(150003).fill(0);
assert.throws(() => applyImportOverrides(large, [duplicate]), /budget/);
assert.deepEqual(
  importedSourceEditIds(
    operations,
    source.nodes.map((n) => n.id),
  ).sort(),
  ['part:child', 'part:other', 'part:root'],
);
const deleted = applyImportOverrides(result, [
  { kind: 'node.delete', id: 'part:group' },
]);
assert.equal(deleted.nodes.length, 3);
assert(
  !deleted.nodes.some(
    (n) => n.id === 'part:other' || n.id === 'part:copy-child',
  ),
);
assert.deepEqual(
  applyImportOverrides(source, [
    { kind: 'node.delete', id: 'part:root' },
    { kind: 'node.delete', id: 'part:other' },
  ]).nodes,
  [],
);
for (const operation of [
  {
    ...duplicate,
    value: { ...duplicate.value, ids: [duplicate.value.ids[0]] },
  },
  {
    ...duplicate,
    value: {
      ...duplicate.value,
      ids: [duplicate.value.ids[0], duplicate.value.ids[0]],
    },
  },
  {
    ...duplicate,
    value: {
      ...duplicate.value,
      ids: [
        { sourceId: 'part:root', id: 'part:other' },
        duplicate.value.ids[1],
      ],
    },
  },
  { ...group, value: { name: 'group', children: ['part:root', 'part:child'] } },
  { ...group, value: { name: 'group', children: ['part:missing'] } },
  { ...group, id: 'part:root' },
  { kind: 'node.delete', id: 'part:missing' },
  { kind: 'node.delete', id: 'part:root', value: true },
])
  assert.throws(() => applyImportOverrides(source, [operation]));
assert.deepEqual(source, before);
console.log(
  'PASS imported semantic subtree duplicate/delete/group, world preservation after edits, deterministic replay, local/source identities and invalid-operation atomicity.',
);
