import assert from 'node:assert/strict';
import { applyImportOverrides, type ImportedDocument } from '../studio/model/model-import-overrides.ts';
import { composeModelMatrix } from '../studio/model/model-geometry.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';

const identity = composeModelMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
const source: ImportedDocument = {
  nodes: [
    {
      id: 'part:triangle',
      name: 'Triangle',
      parentId: null,
      localMatrix: identity,
      worldMatrix: identity,
    },
  ],
  meshes: [
    {
      partId: 'part:triangle',
      nodeId: 'part:triangle',
      parentId: null,
      materialId: 'material:paint',
      geometry: {
        positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
        uvs: [0, 0, 1, 0, 0, 1],
        indices: [0, 1, 2],
        triangleCount: 1,
        bounds: { min: [0, 0, 0], max: [1, 1, 0] },
        conversions: [],
      },
    },
  ],
  materials: [
    {
      id: 'material:paint',
      name: 'Paint',
      baseColor: [1, 1, 1, 1],
      doubleSided: false,
      alphaMode: 'OPAQUE',
      metallicFactor: 0,
      roughnessFactor: 1,
      baseColorTexture: {
        imageHash: 'a'.repeat(64),
        texCoord: 0,
        sampler: {
          wrapS: 33071,
          wrapT: 33648,
          minFilter: 9728,
          magFilter: 9729,
        },
      },
    },
  ],
};
const baseline = structuredClone(source);
const value = { resourceId: 'asset:paint', sha256: 'b'.repeat(64) };
const operation = { kind: 'material.texture', id: 'material:paint', value };
const bindings = new Map([
  [value.resourceId, new Set([value.sha256, 'c'.repeat(64)])],
]);
const edited = applyImportOverrides(source, [operation], bindings);
assert.equal(edited.materials[0].baseColorTexture!.imageHash, value.sha256);
assert.deepEqual(
  edited.materials[0].baseColorTexture!.sampler,
  source.materials[0].baseColorTexture!.sampler,
);
assert.deepEqual(edited.meshes, source.meshes);
assert.deepEqual(source, baseline);
assert.deepEqual(applyImportOverrides(source, [operation], bindings), edited);
const emissionSource = structuredClone(source);
emissionSource.materials[0].emissiveTexture = {
  ...source.materials[0].baseColorTexture!,
  sampler: { ...source.materials[0].baseColorTexture!.sampler, wrapS: 10497 },
};
const emissionOperation = { ...operation, channel: 'emissiveTexture' };
const emissionEdited = applyImportOverrides(
  emissionSource,
  [
    emissionOperation,
    { kind: 'material.emissive', id: 'material:paint', value: [0.2, 0.4, 0.6] },
  ],
  bindings,
);
assert.equal(
  emissionEdited.materials[0].emissiveTexture!.imageHash,
  value.sha256,
);
assert.equal(emissionEdited.materials[0].emissiveTexture!.sampler.wrapS, 10497);
assert.deepEqual(
  emissionEdited.materials[0].baseColorTexture,
  source.materials[0].baseColorTexture,
);
assert.deepEqual(emissionEdited.materials[0].emissiveFactor, [0.2, 0.4, 0.6]);
assert.deepEqual(
  buildImportedGeometry('model:emission', emissionEdited).geometry.materials[0]
    .emissiveFactor,
  [0.2, 0.4, 0.6],
);
const emissionRemoved = applyImportOverrides(emissionEdited, [
  { ...emissionOperation, value: null },
]);
assert.equal(emissionRemoved.materials[0].emissiveTexture, undefined);
assert.deepEqual(
  emissionRemoved.materials[0].baseColorTexture,
  source.materials[0].baseColorTexture,
);
for (const channel of ['', null, 1])
  assert.throws(() =>
    applyImportOverrides(source, [{ ...operation, channel }], bindings),
  );
const normalOperation = { ...operation, channel: 'normalTexture' },
  normal = applyImportOverrides(
    source,
    [
      normalOperation,
      { kind: 'material.normal-scale', id: operation.id, value: 2 },
    ],
    bindings,
  );
assert.equal(normal.materials[0].normalTexture?.scale, 2);
assert.equal(normal.materials[0].normalTexture?.imageHash, value.sha256);
assert(normal.meshes[0].geometry.tangents?.length);
assert.deepEqual(
  normal.materials[0].baseColorTexture,
  source.materials[0].baseColorTexture,
);
assert.equal(
  buildImportedGeometry('model:normal', normal).geometry.materials[0]
    .normalTexture?.scale,
  2,
);
const replaced = applyImportOverrides(
  normal,
  [{ ...normalOperation, value: { ...value, sha256: 'c'.repeat(64) } }],
  bindings,
);
assert.equal(replaced.materials[0].normalTexture?.scale, 2);
assert.deepEqual(replaced.meshes, normal.meshes);
assert.equal(
  applyImportOverrides(normal, [{ ...normalOperation, value: null }])
    .materials[0].normalTexture,
  undefined,
);
for (const value of [-1, 4.1, NaN, '1', null])
  assert.throws(() =>
    applyImportOverrides(normal, [
      { kind: 'material.normal-scale', id: operation.id, value },
    ]),
  );
assert.throws(() =>
  applyImportOverrides(source, [
    { kind: 'material.normal-scale', id: operation.id, value: 1 },
  ]),
);
const badNormal = structuredClone(source);
badNormal.meshes[0].geometry.uvs = [0, 0, 0, 0, 0, 0];
assert.throws(() =>
  applyImportOverrides(badNormal, [normalOperation], bindings),
);
for (const value of [null, [0, 0], [2, 0, 0], [0, NaN, 0]])
  assert.throws(() =>
    applyImportOverrides(
      source,
      [{ kind: 'material.emissive', id: 'material:paint', value }],
      bindings,
    ),
  );
assert.throws(() => applyImportOverrides(source, [emissionOperation]));
assert.equal(
  applyImportOverrides(
    source,
    [operation, { ...operation, value: { ...value, sha256: 'c'.repeat(64) } }],
    bindings,
  ).materials[0].baseColorTexture!.imageHash,
  'c'.repeat(64),
);
const removed = applyImportOverrides(source, [{ ...operation, value: null }]);
assert.equal(removed.materials[0].baseColorTexture, null);
assert.equal(
  applyImportOverrides(removed, [operation], bindings).materials[0]
    .baseColorTexture!.sampler.wrapS,
  10497,
);
assert.equal(
  buildImportedGeometry('model:removed', removed).geometry.meshes.length,
  1,
);
for (const invalid of [
  { ...operation, id: 'material:missing' },
  { ...operation, value: { ...value, sha256: 'd'.repeat(64) } },
  { ...operation, value: { ...value, resourceId: 'asset:other' } },
  {
    ...operation,
    value: { ...value, uri: 'https://example.invalid/image.png' },
  },
  { ...operation, value: { ...value, sha256: 'B'.repeat(64) } },
  { ...operation, value: 'assets/image.png' },
  { ...operation, extra: true },
])
  assert.throws(() => applyImportOverrides(source, [invalid], bindings));
assert.throws(
  () => applyImportOverrides(source, [operation]),
  /verified owned snapshot/,
);
for (const uv of [null, [0, 0], [0, 0, 1, 0, NaN, 1]]) {
  const missingUv = structuredClone(source);
  missingUv.meshes[0].geometry.uvs = uv;
  assert.throws(
    () => applyImportOverrides(missingUv, [operation], bindings),
    /UV0/,
  );
  assert.throws(
    () => applyImportOverrides(missingUv, [emissionOperation], bindings),
    /UV0/,
  );
  assert.equal(
    applyImportOverrides(missingUv, [{ ...operation, value: null }])
      .materials[0].baseColorTexture,
    null,
  );
}
assert.throws(() =>
  applyImportOverrides(
    source,
    [operation, { kind: 'node.rename', id: 'part:missing', value: 'x' }],
    bindings,
  ),
);
assert.deepEqual(source, baseline);
console.log(
  'PASS imported texture replay: exact resource/hash binding, replacement/removal, sampler preservation, UV0 checks, deterministic and atomic clone semantics. Snapshot ingestion and UI are separate integration gates.',
);
