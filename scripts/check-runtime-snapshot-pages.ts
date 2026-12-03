import assert from 'node:assert/strict';
import { packRuntimeSnapshots, readRuntimeSnapshots } from '../studio/runtime-host/runtime-snapshot-pages.ts';
const snapshots = Array.from({ length: 150 }, (_, tick) => ({
  tick,
  scene: {
    id: 'test:scene',
    objects: [
      {
        id: 'test:hero',
        text: '村庄🙂',
        position: tick,
        padding: 'a'.repeat(480000),
      },
    ],
  },
}));
const archive = packRuntimeSnapshots(snapshots);
assert.ok(archive.pages.length > 1);
assert.equal(archive.count, 150);
for (const offset of [0, 31, 32, 33, 63, 149, 150])
  assert.deepEqual(
    readRuntimeSnapshots(archive, offset, 3),
    snapshots.slice(offset, offset + 3),
  );
const corrupt = structuredClone(archive);
corrupt.pages[0].sha256 = '0'.repeat(64);
assert.throws(() => readRuntimeSnapshots(corrupt, 0, 1), {
  code: 'RUNTIME_SNAPSHOT_PAGE_INVALID',
});
const bomb = structuredClone(archive);
bomb.pages[0].bytes = 1024 * 1024 * 1024;
assert.throws(() => readRuntimeSnapshots(bomb, 0, 1), {
  code: 'RUNTIME_SNAPSHOT_PAGE_INVALID',
});
const missing = structuredClone(archive);
missing.pages.pop();
assert.throws(() => readRuntimeSnapshots(missing, 0, 1), {
  code: 'RUNTIME_SNAPSHOT_PAGE_INVALID',
});
assert.deepEqual(readRuntimeSnapshots(packRuntimeSnapshots([]), 0, 1), []);
console.log(
  JSON.stringify({
    passed: true,
    snapshots: 150,
    pages: archive.pages.length,
    rawBytes: archive.pages.reduce((sum, p) => sum + p.bytes, 0),
    wireBytes: Buffer.byteLength(JSON.stringify(archive)),
  }),
);
