import assert from 'node:assert/strict';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
import { readAnimationGltfAccessor, type AnimationAccessorUsage } from '../studio/animation/animation-gltf-accessor.ts';

function fixture(
  type: string,
  componentType: number,
  rows: number[][],
  extra: Record<string, unknown> = {},
) {
  const size = [5120, 5121].includes(componentType)
    ? 1
    : [5122, 5123].includes(componentType)
      ? 2
      : 4;
  const bytes = new Uint8Array(rows.flat().length * size);
  const view = new DataView(bytes.buffer);
  rows.flat().forEach((value, index) => {
    const offset = index * size;
    if (componentType === 5126) view.setFloat32(offset, value, true);
    else if (componentType === 5120) view.setInt8(offset, value);
    else if (componentType === 5121) view.setUint8(offset, value);
    else if (componentType === 5122) view.setInt16(offset, value, true);
    else view.setUint16(offset, value, true);
  });
  return {
    document: {
      buffers: [{ byteLength: bytes.length }],
      bufferViews: [{ buffer: 0, byteLength: bytes.length }],
      accessors: [
        { bufferView: 0, type, componentType, count: rows.length, ...extra },
      ],
    } as Record<string, unknown>,
    buffers: [bytes],
  };
}
const decode = (f: ReturnType<typeof fixture>, usage: AnimationAccessorUsage) =>
  readAnimationGltfAccessor(f.document, f.buffers, 0, usage);
const time = fixture('SCALAR', 5126, [[0], [0.5], [1]], { min: [0], max: [1] });
assert.deepEqual(decode(time, 'time').values, [0, 0.5, 1]);
assert.deepEqual(
  decode(
    fixture('VEC3', 5126, [
      [1, 2, 3],
      [4, 5, 6],
    ]),
    'translation',
  ).values,
  [1, 2, 3, 4, 5, 6],
);
const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -3, 2, -1, 1];
assert.deepEqual(
  decode(fixture('MAT4', 5126, [matrix]), 'inverseBindMatrices').values,
  matrix,
);
assert.deepEqual(
  decode(
    fixture('VEC4', 5120, [[-128, 0, 127, 0]], { normalized: true }),
    'rotation',
  ).values,
  [-1, 0, 1, 0],
);
assert.deepEqual(
  decode(
    fixture('VEC4', 5122, [[-32768, 0, 32767, 0]], { normalized: true }),
    'rotation',
  ).values,
  [-1, 0, 1, 0],
);
assert.deepEqual(
  decode(
    fixture('VEC4', 5123, [[0, 65535, 0, 0]], { normalized: true }),
    'weights',
  ).values,
  [0, 1, 0, 0],
);
assert.deepEqual(
  decode(fixture('VEC4', 5121, [[0, 1, 2, 3]]), 'joints').values,
  [0, 1, 2, 3],
);

// Interleaved joint and normalized weight attributes share the same bytes.
const interleaved = new Uint8Array([
  0, 1, 2, 3, 128, 127, 0, 0, 4, 5, 6, 7, 255, 0, 0, 0,
]);
const interleavedDoc = {
  buffers: [{ byteLength: 16 }],
  bufferViews: [{ buffer: 0, byteLength: 16, byteStride: 8, target: 34962 }],
  accessors: [
    { bufferView: 0, type: 'VEC4', componentType: 5121, count: 2 },
    {
      bufferView: 0,
      byteOffset: 4,
      type: 'VEC4',
      componentType: 5121,
      normalized: true,
      count: 2,
    },
  ],
};
assert.deepEqual(
  readAnimationGltfAccessor(interleavedDoc, [interleaved], 0, 'joints').values,
  [0, 1, 2, 3, 4, 5, 6, 7],
);
assert.deepEqual(
  readAnimationGltfAccessor(interleavedDoc, [interleaved], 1, 'weights').values,
  [128 / 255, 127 / 255, 0, 0, 1, 0, 0, 0],
);

// Sparse replacement with no dense base, non-zero byte offsets, and sliced bytes.
const sparseBytes = new Uint8Array(32);
sparseBytes.set([1, 2], 4);
const sparseView = new DataView(sparseBytes.buffer);
[1, 2, 3, 4, 5, 6].forEach((value, index) =>
  sparseView.setFloat32(8 + index * 4, value, true),
);
const sparse = {
  document: {
    buffers: [{ byteLength: 32 }],
    bufferViews: [
      { buffer: 0, byteOffset: 4, byteLength: 2 },
      { buffer: 0, byteOffset: 8, byteLength: 24 },
    ],
    accessors: [
      {
        type: 'VEC3',
        componentType: 5126,
        count: 3,
        min: [0, 0, 0],
        max: [4, 5, 6],
        sparse: {
          count: 2,
          indices: { bufferView: 0, componentType: 5121 },
          values: { bufferView: 1 },
        },
      },
    ],
  } as Record<string, unknown>,
  buffers: [sparseBytes],
};
assert.deepEqual(
  decode(sparse, 'translation').values,
  [0, 0, 0, 1, 2, 3, 4, 5, 6],
);
const padded = new Uint8Array(40);
padded.set(sparseBytes, 5);
assert.deepEqual(
  decode({ ...sparse, buffers: [padded.subarray(5, 37)] }, 'translation'),
  decode(sparse, 'translation'),
);

let rejected = 0;
// Deliberately mutable malformed fixture shape, never an accepted protocol type.
type MutationDocument = {
  accessors: {
    min?: number[];
    max?: number[];
    count: number;
    byteOffset?: number;
    normalized?: boolean | null;
    bufferView?: number;
    extensions?: Record<string, unknown>;
    sparse: { count: number; indices: { componentType: number } };
  }[];
  bufferViews: { byteStride?: number; target?: number; byteLength: number }[];
};
function reject(
  f: ReturnType<typeof fixture>,
  usage: AnimationAccessorUsage,
  mutate: (doc: MutationDocument, buffers: Uint8Array[]) => void,
  path?: string,
) {
  const copy = structuredClone(f);
  mutate(copy.document as unknown as MutationDocument, copy.buffers);
  assert.throws(
    () => decode(copy, usage),
    (error: unknown) => {
      assert.ok(error instanceof ModelDocumentError);
      assert.equal(error.diagnostic.code, 'ANIMATION_GLTF_ACCESSOR_INVALID');
      if (path) assert.equal(error.diagnostic.path, path);
      return true;
    },
  );
  rejected++;
}
reject(
  time,
  'time',
  (d) => {
    delete d.accessors[0].min;
  },
  '/accessors/0/min',
);
reject(
  time,
  'time',
  (d) => {
    d.accessors[0].max = [2];
  },
  '/accessors/0/max',
);
reject(time, 'time', (_d, b) => {
  new DataView(b[0].buffer).setFloat32(4, 0, true);
});
reject(time, 'time', (_d, b) => {
  new DataView(b[0].buffer).setFloat32(4, NaN, true);
});
reject(time, 'time', (d) => {
  d.bufferViews[0].byteStride = 4;
});
reject(time, 'time', (d) => {
  d.bufferViews[0].target = 34962;
});
reject(time, 'time', (d) => {
  d.accessors[0].count = 1000001;
});
reject(time, 'time', (d) => {
  d.accessors[0].byteOffset = 2;
});
reject(time, 'time', (d) => {
  d.accessors[0].normalized = null;
});
reject(time, 'time', (d) => {
  d.accessors[0].bufferView = 5;
});
reject(time, 'time', (d) => {
  d.bufferViews[0].byteLength = 8;
});
reject(time, 'time', (d) => {
  d.accessors[0].extensions = {};
});
reject(sparse, 'translation', (_d, b) => {
  b[0][5] = 1;
});
reject(sparse, 'translation', (_d, b) => {
  b[0][5] = 3;
});
reject(sparse, 'translation', (d) => {
  d.accessors[0].sparse.count = 4;
});
reject(sparse, 'translation', (d) => {
  d.bufferViews[1].byteStride = 12;
});
reject(sparse, 'translation', (d) => {
  d.accessors[0].sparse.indices.componentType = 5126;
});
reject(sparse, 'translation', (d) => {
  d.accessors[0].byteOffset = 0;
});
reject(fixture('VEC4', 5126, [[-1, 1, 0, 0]]), 'weights', () => {});
reject(
  fixture('VEC4', 5121, [[1, 2, 3, 4]], { normalized: true }),
  'joints',
  () => {},
);
reject(
  fixture('VEC4', 5120, [[1, 2, 3, 4]], { normalized: true }),
  'weights',
  () => {},
);
reject(fixture('VEC4', 5121, [[1, 2, 3, 4]]), 'rotation', () => {});
assert.deepEqual(decode(time, 'time').values, [0, 0.5, 1]);
console.log(
  `PASS P48 animation accessor: TRS, MAT4, normalized components, interleaved/sparse/sliced buffers, ${rejected} malformed inputs; static importer unchanged.`,
);
