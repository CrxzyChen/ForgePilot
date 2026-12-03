import assert from 'node:assert/strict';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { composeModelMatrix } from '../studio/model/model-geometry.ts';
import type { ImportedDocument } from '../studio/model/model-import-overrides.ts';
import { applyImportOverrides } from '../studio/model/model-import-overrides.ts';
const normal = [Math.SQRT1_2, Math.SQRT1_2, 0];
const source: ImportedDocument = {
  nodes: [
    {
      id: 'part:triangle',
      parentId: null,
      name: 'Triangle',
      localMatrix: [],
      worldMatrix: composeModelMatrix([3, 4, 5], [0, 0, 0, 1], [2, 1, 1]),
    },
  ],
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
      partId: 'part:triangle',
      nodeId: 'part:triangle',
      parentId: null,
      materialId: 'material:white',
      geometry: {
        positions: [0, 0, 0, 0, 0, 1, 1, -1, 0],
        normals: [...normal, ...normal, ...normal],
        uvs: [0, 0, 0, 1, 1, 0],
        indices: [0, 1, 2],
        bounds: { min: [0, -1, 0], max: [1, 0, 1] },
        triangleCount: 1,
        conversions: [],
      },
    },
  ],
};
const baseline = structuredClone(source);
const masked = structuredClone(source);
masked.materials[0].alphaMode = 'MASK';
masked.materials[0].alphaCutoff = 0.3;
masked.materials[0].baseColor[3] = 0.4;
masked.materials[0].doubleSided = true;
const maskedDraw = buildImportedGeometry('model:mask', masked).geometry
  .materials[0];
assert.equal(maskedDraw.alphaMode, 'MASK');
assert.equal(maskedDraw.alphaCutoff, 0.3);
assert.equal(maskedDraw.baseColor[3], 0.4);
assert.equal(maskedDraw.doubleSided, true);
const maskedEdit = applyImportOverrides(masked, [
  { kind: 'material.color', id: 'material:white', value: [1, 1, 1, 0.7] },
]);
assert.equal(maskedEdit.materials[0].baseColor[3], 0.7);
masked.materials[0].alphaMode = 'BLEND';
assert.throws(
  () => buildImportedGeometry('model:blend', masked),
  /cutoff.*MASK/,
);
delete masked.materials[0].alphaCutoff;
const blended = buildImportedGeometry('model:blend', masked).geometry
  .materials[0];
assert.equal(blended.alphaMode, 'BLEND');
assert.equal(blended.baseColor[3], 0.4);
const reflected = applyImportOverrides(source, [
  {
    kind: 'node.transform',
    id: 'part:triangle',
    translation: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    scale: [-2, 1, 1],
  },
]);
const reflectedDraw = buildImportedGeometry(
  'model:reflected-overlay',
  reflected,
);
assert.deepEqual(reflectedDraw.mirroredParts, ['part:triangle']);
assert.deepEqual(reflectedDraw.geometry.meshes[0].indices, [0, 2, 1]);
assert.deepEqual(source, baseline);
const opaque = structuredClone(source);
opaque.materials[0].baseColor[3] = 0.2;
assert.equal(
  buildImportedGeometry('model:test', opaque).geometry.materials[0]
    .baseColor[3],
  1,
);
assert.equal(opaque.materials[0].baseColor[3], 0.2);
const result = buildImportedGeometry('model:test', source);
assert.deepEqual(result.geometry.bounds, { min: [3, 3, 5], max: [5, 4, 6] });
assert(
  Math.abs(result.geometry.meshes[0].normals[0] - 1 / Math.sqrt(5)) < 1e-12,
);
assert(
  Math.abs(result.geometry.meshes[0].normals[1] - 2 / Math.sqrt(5)) < 1e-12,
);
for (const matrix of [
  composeModelMatrix([0, 0, 0], [0, 0, 0, 1], [-2, 1, 1]),
  composeModelMatrix([2, 3, 4], [0, 0, Math.SQRT1_2, Math.SQRT1_2], [2, 3, 4]),
  [1, 0, 0, 0, 0.5, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
]) {
  const input = structuredClone(source);
  input.nodes[0].worldMatrix = matrix;
  const output = buildImportedGeometry('model:test', input);
  const mesh = output.geometry.meshes[0];
  const [a, b, c] = mesh.indices.map((index) =>
    mesh.positions.slice(index * 3, index * 3 + 3),
  );
  const u = b.map((value, i) => value - a[i]),
    v = c.map((value, i) => value - a[i]);
  const cross = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const n = mesh.normals.slice(0, 3);
  assert(Math.abs(u.reduce((sum, value, i) => sum + value * n[i], 0)) < 1e-10);
  assert(Math.abs(v.reduce((sum, value, i) => sum + value * n[i], 0)) < 1e-10);
  assert(cross.reduce((sum, value, i) => sum + value * n[i], 0) > 0);
  assert(Math.abs(Math.hypot(...n) - 1) < 1e-12);
  if (matrix[0] === -2)
    assert.deepEqual(output.mirroredParts, ['part:triangle']);
}
const singular = structuredClone(source);
singular.nodes[0].worldMatrix = composeModelMatrix(
  [0, 0, 0],
  [0, 0, 0, 1],
  [0, 1, 1],
);
assert.throws(() => buildImportedGeometry('model:test', singular), /Singular/);
const oversized = structuredClone(source);
oversized.nodes[0].worldMatrix[12] = 1e7;
assert.throws(() => buildImportedGeometry('model:test', oversized), /bounds/);
assert.deepEqual(source, baseline);
assert.deepEqual(result.geometry.meshes[0].uvs, source.meshes[0].geometry.uvs);
const sharedTexture = structuredClone(source);
sharedTexture.materials = [
  'first',
  'shared',
  'other-sampler',
  'other-image',
].map((name, index) => ({
  ...structuredClone(source.materials[0]),
  id: `material:${name}`,
  baseColorTexture: {
    imageHash: (index === 3 ? 'b' : 'a').repeat(64),
    texCoord: 0,
    sampler: {
      wrapS: index === 2 ? 33071 : 10497,
      wrapT: 10497,
      minFilter: null,
      magFilter: null,
    },
  },
}));
sharedTexture.meshes[0].materialId = 'material:first';
const sharedBefore = structuredClone(sharedTexture);
const sharedDraw = buildImportedGeometry('model:shared-texture', sharedTexture);
assert.equal(
  sharedDraw.textures.length,
  3,
  'Identical image/sampler bindings must be shared, not repeated per material.',
);
assert.equal(
  sharedDraw.geometry.materials[0].baseColorTexture?.resourceId,
  sharedDraw.geometry.materials[1].baseColorTexture?.resourceId,
);
assert.notEqual(
  sharedDraw.geometry.materials[0].baseColorTexture?.resourceId,
  sharedDraw.geometry.materials[2].baseColorTexture?.resourceId,
);
assert.notEqual(
  sharedDraw.geometry.materials[0].baseColorTexture?.resourceId,
  sharedDraw.geometry.materials[3].baseColorTexture?.resourceId,
);
assert.deepEqual(
  sharedTexture,
  sharedBefore,
  'Derived binding deduplication must not change the imported document.',
);
console.log(
  'PASS imported geometry positions, inverse-transpose smooth normals, mirror winding, shear, bounds and source preservation.',
);
