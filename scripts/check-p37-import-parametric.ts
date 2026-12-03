import assert from 'node:assert/strict';
import { applyImportOverrides, type ImportedDocument } from '../studio/model/model-import-overrides.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { composeModelMatrix } from '../studio/model/model-geometry.ts';
import { importedSourceEditIds } from '../studio/model/model-import-structure.ts';

const matrix = composeModelMatrix([5, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
const source: ImportedDocument = {
  nodes: [
    {
      id: 'part:external',
      name: 'External',
      parentId: null,
      localMatrix: matrix,
      worldMatrix: matrix,
    },
  ],
  meshes: [],
  materials: [
    {
      id: 'material:paint',
      name: 'Paint',
      baseColor: [1, 1, 1, 1],
      doubleSided: false,
      alphaMode: 'OPAQUE',
      metallicFactor: 0,
      roughnessFactor: 1,
      baseColorTexture: null,
    },
  ],
};
const original = structuredClone(source);
const add = {
  kind: 'node.add-parametric',
  id: 'part:local',
  value: {
    name: 'Local block',
    parentId: 'part:external',
    materialId: 'material:paint',
    geometry: { kind: 'box', size: [{ parameter: 'parameter:width' }, 1, 1] },
    parameters: [{ id: 'parameter:width', value: 2 }],
  },
};
const added = applyImportOverrides(source, [add]);
assert.deepEqual(source, original);
assert.deepEqual(added, applyImportOverrides(source, [add]));
assert.equal(added.nodes.length, 2);
assert.equal(added.meshes.length, 1);
const geometry = buildImportedGeometry('model:test', added);
assert.equal(geometry.geometry.triangleCount, 12);
assert.deepEqual(geometry.geometry.bounds, {
  min: [4, -0.5, -0.5],
  max: [6, 0.5, 0.5],
});
const resize = {
  kind: 'node.geometry',
  id: 'part:local',
  value: {
    geometry: add.value.geometry,
    parameters: [{ id: 'parameter:width', value: 4 }],
  },
};
const resized = applyImportOverrides(source, [add, resize]);
const normalSource = structuredClone(source);
normalSource.materials[0].normalTexture = {
  imageHash: 'a'.repeat(64),
  texCoord: 0,
  scale: 1,
  sampler: { wrapS: 10497, wrapT: 10497, minFilter: null, magFilter: null },
};
const normalBaseline = structuredClone(normalSource);
for (const operations of [[add], [add, resize]]) {
  const normalModel = applyImportOverrides(normalSource, operations);
  const draw = buildImportedGeometry('model:normal-local', normalModel);
  assert(
    draw.geometry.meshes.every(
      (mesh) => mesh.tangents?.length === (mesh.positions.length / 3) * 4,
    ),
  );
  assert.equal(draw.geometry.materials[0].normalTexture?.scale, 1);
  assert.deepEqual(
    normalModel.nodes[1].localParametric?.geometry,
    add.value.geometry,
  );
}
assert.deepEqual(normalSource, normalBaseline);
assert.deepEqual(buildImportedGeometry('model:test', resized).geometry.bounds, {
  min: [3, -0.5, -0.5],
  max: [7, 0.5, 0.5],
});
assert.equal(resized.nodes[1].id, added.nodes[1].id);
const duplicate = {
  kind: 'node.duplicate',
  id: 'part:local',
  value: {
    name: 'Independent local block',
    ids: [{ sourceId: 'part:local', id: 'part:copy' }],
  },
};
const copied = applyImportOverrides(source, [
  add,
  duplicate,
  { ...resize, id: 'part:copy' },
]);
assert.equal(
  copied.nodes.find((node) => node.id === 'part:local')!.localParametric!
    .parameters[0].value,
  2,
);
assert.equal(
  copied.nodes.find((node) => node.id === 'part:copy')!.localParametric!
    .parameters[0].value,
  4,
);
assert.equal(
  copied.meshes.find((mesh) => mesh.nodeId === 'part:local')!.geometry.bounds
    .max[0],
  1,
);
assert.equal(
  copied.meshes.find((mesh) => mesh.nodeId === 'part:copy')!.geometry.bounds
    .max[0],
  2,
);
assert.deepEqual(
  importedSourceEditIds([add], ['part:external', 'material:paint']),
  ['part:external', 'material:paint'],
);
assert.throws(
  () => applyImportOverrides(source, [{ ...resize, id: 'part:external' }]),
  /parametric|parameter/i,
);
assert.throws(
  () => applyImportOverrides(source, [add, add]),
  /identity|exists/i,
);
assert.throws(
  () =>
    applyImportOverrides(source, [
      { ...add, value: { ...add.value, parentId: 'part:missing' } },
    ]),
  /parent/i,
);
assert.throws(
  () =>
    applyImportOverrides(source, [
      { ...add, value: { ...add.value, materialId: 'material:missing' } },
    ]),
  /material/i,
);
assert.throws(() =>
  applyImportOverrides(source, [
    add,
    {
      ...resize,
      value: {
        ...resize.value,
        parameters: [
          { id: 'parameter:width', value: { parameter: 'parameter:width' } },
        ],
      },
    },
  ]),
);
assert.deepEqual(source, original);
for (const shape of [
  { kind: 'plane', size: [2, 3] },
  { kind: 'sphere', radius: 1, segments: 8, rings: 4 },
  { kind: 'cylinder', radius: 1, height: 2, segments: 8 },
  {
    kind: 'extrusion',
    outline: [
      [0, 0],
      [2, 0],
      [2, 1],
      [0, 1],
    ],
    depth: 1,
  },
]) {
  const operation = {
    ...add,
    value: { ...add.value, geometry: shape, parameters: [] },
  };
  const first = applyImportOverrides(source, [operation]);
  assert.deepEqual(first, applyImportOverrides(source, [operation]));
  const draw = buildImportedGeometry('model:test', first);
  assert.ok(draw.geometry.triangleCount > 0);
  assert.ok(draw.geometry.meshes[0].positions.every(Number.isFinite));
  assert.equal(
    draw.geometry.meshes[0].uvs.length,
    (draw.geometry.meshes[0].positions.length / 3) * 2,
  );
}
const full = structuredClone(added);
full.meshes[0].geometry.indices = Array(299970).fill(0);
assert.throws(
  () => applyImportOverrides(full, [{ ...add, id: 'part:over-budget' }]),
  /budget/i,
);
const many = structuredClone(added);
many.meshes = Array.from({ length: 250 }, (_, index) => ({
  ...many.meshes[0],
  partId: `part:mesh-${index}`,
}));
assert.throws(
  () => applyImportOverrides(many, [{ ...add, id: 'part:over-count' }]),
  /budget/i,
);
assert.deepEqual(source, original);
console.log(
  'PASS imported local parametric addition: deterministic geometry, scoped parameters, source preservation, identity and reference validation.',
);
