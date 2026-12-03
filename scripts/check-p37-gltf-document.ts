import assert from 'node:assert/strict';
import { readStaticGltfDocument } from '../studio/model/model-gltf-document.ts';

// Independent hand-authored triangle fixture, not the Studio exporter.
const values = new Float32Array([
  0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1,
]);
const bytes = new Uint8Array(values.buffer);
const source = {
  asset: { version: '2.0' },
  buffers: [{ byteLength: bytes.length }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: 36 },
    { buffer: 0, byteOffset: 36, byteLength: 36 },
  ],
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: 3,
      type: 'VEC3',
      min: [0, 0, 0],
      max: [1, 1, 0],
    },
    { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
  ],
  meshes: [
    { primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: 0 }] },
  ],
  materials: [
    {
      name: 'plain',
      pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 },
    },
  ],
  nodes: [
    { name: 'first', mesh: 0 },
    { name: 'second', mesh: 0, translation: [2, 0, 0] },
  ],
  scenes: [{ nodes: [0, 1] }],
  scene: 0,
};
function inspect(document: Record<string, unknown> = source) {
  return readStaticGltfDocument(
    document,
    [bytes],
    new Map(),
    'unused-no-images',
  );
}
const result = inspect();
assert.equal(result.triangleCount, 2);
assert.equal(result.parts.length, 2);
assert.equal(result.parts[0].geometry, result.parts[1].geometry);
assert.equal(result.hierarchy.nodes[1].worldMatrix[12], 2);
assert.equal(result.requiresConversion, false);
assert.throws(() => inspect({ ...source, asset: { version: '1.0' } }), /2.0/);
assert.throws(() => inspect({ ...source, animations: [{}] }), /conversion/);
assert.throws(
  () => inspect({ ...source, extensionsRequired: ['unknown'] }),
  /conversion/,
);
assert.throws(
  () => inspect({ ...source, buffers: [{ byteLength: bytes.length + 1 }] }),
  /byte length/,
);
assert.throws(
  () => inspect({ ...source, scenes: [{ nodes: [] }] }),
  /no static/,
);
const manyNodes = Array.from({ length: 251 }, () => ({ mesh: 0 }));
assert.throws(
  () =>
    inspect({
      ...source,
      nodes: manyNodes,
      scenes: [{ nodes: manyNodes.map((_, i) => i) }],
    }),
  /250/,
);
assert.equal(inspect({ ...source, materials: [{}] }).requiresConversion, false);
const conversion = readStaticGltfDocument(
  { ...source, materials: [{}] },
  [bytes],
  new Map(),
  '',
  { standardPbr: false, missingNormals: 'reject' },
);
assert.equal(conversion.requiresConversion, true);
assert.deepEqual(conversion.limitations, ['METALLIC_ROUGHNESS']);
// Shared geometry still counts once per visible instance, before image decode.
const repeated = new Uint8Array(bytes.length + 501 * 3 * 2);
repeated.set(bytes);
const indexView = new DataView(repeated.buffer);
for (let i = 0; i < 501 * 3; i++)
  indexView.setUint16(bytes.length + i * 2, i % 3, true);
const instances = Array.from({ length: 200 }, () => ({ mesh: 0 }));
assert.throws(
  () =>
    readStaticGltfDocument(
      {
        ...source,
        buffers: [{ byteLength: repeated.length }],
        bufferViews: [
          ...source.bufferViews,
          { buffer: 0, byteOffset: bytes.length, byteLength: 501 * 3 * 2 },
        ],
        accessors: [
          ...source.accessors,
          {
            bufferView: 2,
            componentType: 5123,
            count: 501 * 3,
            type: 'SCALAR',
          },
        ],
        meshes: [
          { primitives: [{ ...source.meshes[0].primitives[0], indices: 2 }] },
        ],
        nodes: instances,
        scenes: [{ nodes: instances.map((_, i) => i) }],
      },
      [repeated],
      new Map(),
      'unused-no-images',
    ),
  /100000/,
);
const missingUv = {
  ...source,
  materials: [
    {
      pbrMetallicRoughness: {
        metallicFactor: 0,
        baseColorTexture: { index: 0 },
      },
    },
  ],
  textures: [{ source: 0 }],
  images: [{ uri: 'missing.png' }],
};
assert.throws(() => inspect(missingUv), /UV0/);
console.log(
  'P37 whole-document hierarchy, instancing, material limitations and budgets passed.',
);
