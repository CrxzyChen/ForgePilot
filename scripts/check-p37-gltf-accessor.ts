import assert from 'node:assert/strict';
import { readStaticGltfAccessor, type StaticAccessorUsage } from '../studio/model/model-gltf-accessor.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const data = Buffer.alloc(100);
for (const index of [null, -1, 0.5, NaN, '0', { toString: null }]) {
  assert.throws(
    () => readStaticGltfAccessor({ accessors: [] }, [], index, 'position'),
    (error: unknown) => error instanceof ModelDocumentError,
  );
}
for (let row = 0; row < 3; row++)
  for (let column = 0; column < 3; column++)
    data.writeFloatLE(row + column, 8 + row * 24 + column * 4);
const doc = {
  buffers: [{ byteLength: 100 }],
  bufferViews: [{ buffer: 0, byteOffset: 4, byteLength: 80, byteStride: 24 }],
  accessors: [
    {
      bufferView: 0,
      byteOffset: 4,
      componentType: 5126,
      type: 'VEC3',
      count: 3,
      min: [0, 1, 2],
      max: [2, 3, 4],
    },
  ],
};
assert.deepEqual(
  readStaticGltfAccessor(doc, [data], 0, 'position').values,
  [0, 1, 2, 1, 2, 3, 2, 3, 4],
);
const back = Buffer.concat([Buffer.alloc(3), data]);
assert.deepEqual(
  readStaticGltfAccessor(doc, [back.subarray(3)], 0, 'position').values,
  [0, 1, 2, 1, 2, 3, 2, 3, 4],
);
function rejected(
  input: Record<string, unknown>,
  bytes: Uint8Array[] = [data],
  usage: StaticAccessorUsage = 'position',
) {
  assert.throws(
    () => readStaticGltfAccessor(input, bytes, 0, usage),
    (error: unknown) => error instanceof ModelDocumentError,
  );
}
for (const patch of [
  { count: 300001 },
  { count: 0 },
  { byteOffset: 2 },
  { min: [-1, 1, 2] },
  { max: [2, 3, NaN] },
  { sparse: {} },
  { componentType: 5123 },
  { normalized: true },
  { normalized: null },
  { byteOffset: null },
  { type: 'VEC2' },
]) {
  rejected({ ...doc, accessors: [{ ...doc.accessors[0], ...patch }] });
}
for (const patch of [
  { byteLength: 12 },
  { byteOffset: 90 },
  { byteStride: 8 },
  { byteStride: 13 },
  { byteStride: 256 },
  { buffer: 1 },
  { target: 34963 },
])
  rejected({ ...doc, bufferViews: [{ ...doc.bufferViews[0], ...patch }] });
const bad = Buffer.from(data);
bad.writeFloatLE(Infinity, 8);
rejected(doc, [bad]);
rejected(doc, [Buffer.alloc(10)]);
for (const [component, size] of [
  [5121, 1],
  [5123, 2],
  [5125, 4],
]) {
  const bytes = Buffer.alloc(3 * size);
  for (let i = 0; i < 3; i++) bytes.writeUIntLE(i, i * size, size);
  const input = {
    buffers: [{ byteLength: bytes.length }],
    bufferViews: [{ buffer: 0, byteLength: bytes.length }],
    accessors: [
      { bufferView: 0, componentType: component, type: 'SCALAR', count: 3 },
    ],
  };
  assert.deepEqual(
    readStaticGltfAccessor(input, [bytes], 0, 'indices').values,
    [0, 1, 2],
  );
}
for (const [component, size, max] of [
  [5121, 1, 255],
  [5123, 2, 65535],
]) {
  const bytes = Buffer.alloc(8);
  bytes.writeUIntLE(max, size, size);
  bytes.writeUIntLE(max, 4, size);
  const input = {
    buffers: [{ byteLength: 8 }],
    bufferViews: [{ buffer: 0, byteLength: 8, byteStride: 4 }],
    accessors: [
      {
        bufferView: 0,
        componentType: component,
        type: 'VEC2',
        normalized: true,
        count: 2,
      },
    ],
  };
  assert.deepEqual(
    readStaticGltfAccessor(input, [bytes], 0, 'uv0').values,
    [0, 1, 1, 0],
  );
}
assert.deepEqual(
  readStaticGltfAccessor(
    {
      accessors: [
        {
          componentType: 5126,
          type: 'VEC3',
          count: 1,
          min: [0, 0, 0],
          max: [0, 0, 0],
        },
      ],
    },
    [],
    0,
    'position',
  ).values,
  [0, 0, 0],
);
console.log(
  'PASS static glTF accessor float/interleaved reads, index widths, normalized UVs, offsets, bounds and allocation guards. Mesh/scene/material import not yet complete.',
);
