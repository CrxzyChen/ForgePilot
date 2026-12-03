import assert from 'node:assert/strict';
import { readStaticGltfPrimitive } from '../studio/model/model-gltf-primitive.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
const bytes = Buffer.alloc(104);
const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0],
  normals = [0, 0, 1, 0, 0, 1, 0, 0, 1],
  uvs = [0, 0, 1, 0, 0, 1];
positions.forEach((n, i) => bytes.writeFloatLE(n, i * 4));
normals.forEach((n, i) => bytes.writeFloatLE(n, 36 + i * 4));
uvs.forEach((n, i) => bytes.writeFloatLE(n, 72 + i * 4));
[0, 1, 2].forEach((n, i) => bytes.writeUInt16LE(n, 96 + i * 2));
const doc = {
  buffers: [{ byteLength: 104 }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: 36 },
    { buffer: 0, byteOffset: 36, byteLength: 36 },
    { buffer: 0, byteOffset: 72, byteLength: 24 },
    { buffer: 0, byteOffset: 96, byteLength: 6 },
  ],
  accessors: [
    {
      bufferView: 0,
      type: 'VEC3',
      componentType: 5126,
      count: 3,
      min: [0, 0, 0],
      max: [1, 1, 0],
    },
    { bufferView: 1, type: 'VEC3', componentType: 5126, count: 3 },
    { bufferView: 2, type: 'VEC2', componentType: 5126, count: 3 },
    { bufferView: 3, type: 'SCALAR', componentType: 5123, count: 3 },
  ],
};
const primitive = {
  attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
  indices: 3,
};
const mesh = readStaticGltfPrimitive(doc, [bytes], primitive);
const tangentBytes = Buffer.alloc(48);
for (let i = 0; i < 3; i++) {
  tangentBytes.writeFloatLE(1, i * 16);
  tangentBytes.writeFloatLE(1, i * 16 + 12);
}
const withTangents = {
  ...doc,
  buffers: [...doc.buffers, { byteLength: 48 }],
  bufferViews: [
    ...doc.bufferViews,
    { buffer: 1, byteOffset: 0, byteLength: 48 },
  ],
  accessors: [
    ...doc.accessors,
    { bufferView: 4, type: 'VEC4', componentType: 5126, count: 3 },
  ],
};
const tangentPrimitive = {
  ...primitive,
  attributes: { ...primitive.attributes, TANGENT: 4 },
};
assert.throws(
  () =>
    readStaticGltfPrimitive(
      withTangents,
      [bytes, tangentBytes],
      tangentPrimitive,
    ),
  /explicit compatibility/,
);
const converted = readStaticGltfPrimitive(
  withTangents,
  [bytes, tangentBytes],
  tangentPrimitive,
  { missingNormals: 'reject', dropTangents: true },
);
assert.deepEqual(converted.positions, positions);
assert.deepEqual(converted.conversions, ['DROPPED_TANGENTS_FOR_BASE_COLOR']);
const kept = readStaticGltfPrimitive(
  withTangents,
  [bytes, tangentBytes],
  tangentPrimitive,
  { missingNormals: 'reject', preserveTangents: true },
);
assert.deepEqual(kept.tangents, [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
assert.deepEqual(kept.conversions, []);
assert.equal(converted.tangents, undefined);
const negative = Buffer.from(tangentBytes);
for (let i = 0; i < 3; i++) negative.writeFloatLE(-1, i * 16 + 12);
assert.deepEqual(
  readStaticGltfPrimitive(withTangents, [bytes, negative], tangentPrimitive, {
    missingNormals: 'reject',
    preserveTangents: true,
  }).tangents,
  [1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1],
);
assert.throws(
  () =>
    readStaticGltfPrimitive(
      withTangents,
      [bytes, tangentBytes],
      tangentPrimitive,
      { missingNormals: 'reject', preserveTangents: true, dropTangents: true },
    ),
  /both drop and preserve/,
);
for (const attributes of [
  { POSITION: 0, TEXCOORD_0: 2, TANGENT: 4 },
  { POSITION: 0, NORMAL: 1, TANGENT: 4 },
])
  assert.throws(
    () =>
      readStaticGltfPrimitive(
        withTangents,
        [bytes, tangentBytes],
        { attributes, indices: 3 },
        { missingNormals: 'generate-flat', preserveTangents: true },
      ),
    /requires authored/,
  );
const parallel = Buffer.from(tangentBytes);
parallel.writeFloatLE(0, 0);
parallel.writeFloatLE(1, 8);
assert.throws(
  () =>
    readStaticGltfPrimitive(withTangents, [bytes, parallel], tangentPrimitive, {
      missingNormals: 'reject',
      preserveTangents: true,
    }),
  /orthogonal/,
);
tangentBytes.writeFloatLE(0, 12);
assert.throws(
  () =>
    readStaticGltfPrimitive(
      withTangents,
      [bytes, tangentBytes],
      tangentPrimitive,
      { missingNormals: 'reject', dropTangents: true },
    ),
  /signed handedness/,
);
tangentBytes.writeFloatLE(1, 12);
tangentBytes.writeFloatLE(Number.NaN, 0);
assert.throws(() =>
  readStaticGltfPrimitive(
    withTangents,
    [bytes, tangentBytes],
    tangentPrimitive,
    { missingNormals: 'reject', dropTangents: true },
  ),
);
assert.deepEqual(mesh.positions, positions);
assert.deepEqual(mesh.normals, normals);
assert.deepEqual(mesh.uvs, uvs);
assert.deepEqual(mesh.indices, [0, 1, 2]);
assert.equal(mesh.triangleCount, 1);
assert.deepEqual(mesh.bounds, { min: [0, 0, 0], max: [1, 1, 0] });
assert.deepEqual(
  readStaticGltfPrimitive(doc, [bytes], { attributes: primitive.attributes })
    .indices,
  [0, 1, 2],
);
const noNormals = { attributes: { POSITION: 0, TEXCOORD_0: 2 }, indices: 3 };
const flat = readStaticGltfPrimitive(doc, [bytes], noNormals, {
  missingNormals: 'generate-flat',
});
assert.deepEqual(flat.normals, normals);
assert.deepEqual(flat.uvs, uvs);
assert.deepEqual(flat.conversions, ['GENERATED_FLAT_NORMALS']);
assert.equal(
  readStaticGltfPrimitive(doc, [bytes], {
    attributes: { POSITION: 0, NORMAL: 1 },
    indices: 3,
  }).uvs,
  null,
);
const rejected = (f: () => unknown) =>
  assert.throws(f, (error: unknown) => error instanceof ModelDocumentError);
rejected(() => readStaticGltfPrimitive(doc, [bytes], noNormals));
for (const patch of [
  { mode: 0 },
  { mode: null },
  { targets: [] },
  { extensions: {} },
  { attributes: { ...primitive.attributes, COLOR_0: 1 } },
])
  rejected(() =>
    readStaticGltfPrimitive(doc, [bytes], { ...primitive, ...patch }),
  );
const invalid = Buffer.from(bytes);
invalid.writeUInt16LE(3, 100);
rejected(() => readStaticGltfPrimitive(doc, [invalid], primitive));
invalid.writeUInt16LE(65535, 100);
rejected(() => readStaticGltfPrimitive(doc, [invalid], primitive));
const mismatched = structuredClone(doc);
mismatched.accessors[1].count = 2;
rejected(() => readStaticGltfPrimitive(mismatched, [bytes], primitive));
const badNormal = Buffer.from(bytes);
badNormal.writeFloatLE(0, 44);
rejected(() => readStaticGltfPrimitive(doc, [badNormal], primitive));
const reversed = Buffer.from(bytes);
reversed.writeUInt16LE(2, 98);
reversed.writeUInt16LE(1, 100);
const reversedMesh = readStaticGltfPrimitive(doc, [reversed], noNormals, {
  missingNormals: 'generate-flat',
});
assert.deepEqual(reversedMesh.normals, [0, 0, -1, 0, 0, -1, 0, 0, -1]);
assert.deepEqual(reversedMesh.uvs, [0, 0, 0, 1, 1, 0]);
console.log(
  'PASS static triangle assembly, attribute parity, bounds, indexed/non-indexed inputs, explicit flat normals, UV preservation and invalid mesh rejection. Scene/material/import workflow remains pending.',
);
