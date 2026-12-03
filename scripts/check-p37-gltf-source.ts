import assert from 'node:assert/strict';
import { resolveGltfSource } from '../studio/model/model-gltf-source.ts';

const json = (value: unknown) => Buffer.from(JSON.stringify(value));
const source = json({
  asset: { version: '2.0' },
  buffers: [{ uri: 'mesh%20data.bin', byteLength: 4 }],
  images: [{ uri: 'textures/color.png' }],
});
const files = new Map<string, Uint8Array>([
  ['model/scene.gltf', source],
  ['model/mesh data.bin', Buffer.from([1, 2, 3, 4])],
  ['model/textures/color.png', Buffer.from([5, 6])],
]);
const result = resolveGltfSource('model/scene.gltf', files);
assert.equal(result.format, 'gltf');
assert.equal(result.snapshot.length, 3);
assert.deepEqual(result.buffers[0], files.get('model/mesh data.bin'));
assert.equal(
  result.dependencies.get('textures/color.png'),
  files.get('model/textures/color.png'),
);
assert.equal(
  resolveGltfSource('model/scene.gltf', new Map([...files].reverse()))
    .snapshotHash,
  result.snapshotHash,
);
const changed = new Map(files);
changed.set('model/textures/color.png', Buffer.from([7, 8]));
assert.notEqual(
  resolveGltfSource('model/scene.gltf', changed).snapshotHash,
  result.snapshotHash,
);
changed.delete('model/mesh data.bin');
assert.throws(
  () => resolveGltfSource('model/scene.gltf', changed),
  /Missing authorized dependency/,
);
for (const uri of [
  '../secret.bin',
  'https://host/model.bin',
  'file:secret',
  'C:/secret',
  '%2e%2e/secret',
  'dir%2fsecret',
  'data:application/octet-stream;base64,AAAA',
]) {
  const input = new Map(files);
  input.set('model/scene.gltf', json({ buffers: [{ uri, byteLength: 4 }] }));
  assert.throws(() => resolveGltfSource('model/scene.gltf', input));
}
assert.throws(
  () =>
    resolveGltfSource(
      'model/scene.gltf',
      new Map([...files, ['MODEL/SCENE.gltf', source]]),
    ),
  /collision/,
);
assert.throws(() =>
  resolveGltfSource(
    'model/scene.gltf',
    new Map([...files, ['bad/../path', source]]),
  ),
);
assert.throws(
  () =>
    resolveGltfSource(
      'a.gltf',
      new Map(Array.from({ length: 257 }, (_, i) => [`${i}.gltf`, source])),
    ),
  /256/,
);
const large = new Uint8Array(64 * 1024 * 1024);
assert.throws(
  () =>
    resolveGltfSource(
      'model/scene.gltf',
      new Map([...files, ['a.bin', large], ['b.bin', large]]),
    ),
  /128 MiB/,
);
for (const bytes of [
  Buffer.from([0xff]),
  Buffer.from('[1]'),
  Buffer.from('{'),
  Buffer.from('['.repeat(129)),
  Buffer.from([0xef, 0xbb, 0xbf, 123, 125]),
])
  assert.throws(() =>
    resolveGltfSource('bad.gltf', new Map([['bad.gltf', bytes]])),
  );

function glb(binary: Buffer, declared = 3) {
  const document = json({
    asset: { version: '2.0' },
    buffers: [{ byteLength: declared }],
  });
  const jsonLength = Math.ceil(document.length / 4) * 4;
  const output = Buffer.alloc(12 + 8 + jsonLength + 8 + binary.length);
  output.writeUInt32LE(0x46546c67, 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(jsonLength, 12);
  output.writeUInt32LE(0x4e4f534a, 16);
  output.fill(32, 20, 20 + jsonLength);
  document.copy(output, 20);
  output.writeUInt32LE(binary.length, 20 + jsonLength);
  output.writeUInt32LE(0x004e4942, 24 + jsonLength);
  binary.copy(output, 28 + jsonLength);
  return output;
}
const good = resolveGltfSource(
  'a.glb',
  new Map([['a.glb', glb(Buffer.from([1, 2, 3, 0]))]]),
);
assert.deepEqual([...good.buffers[0]], [1, 2, 3]);
assert.equal(good.snapshot.length, 1);
assert.throws(
  () =>
    resolveGltfSource(
      'a.glb',
      new Map([['a.glb', glb(Buffer.from([1, 2, 3, 4]))]]),
    ),
  /padding/,
);
assert.throws(
  () => resolveGltfSource('a.glb', new Map([['a.glb', glb(Buffer.alloc(8))]])),
  /padded/,
);
assert.throws(
  () =>
    resolveGltfSource(
      'a.gltf',
      new Map([['a.gltf', json({ buffers: [{ byteLength: 3 }] })]]),
    ),
  /Missing/,
);
console.log(
  'PASS GLB/glTF authorized snapshot resolution, dependency closure hashes, traversal/missing files, UTF-8/depth, padding and aggregate input budgets.',
);
