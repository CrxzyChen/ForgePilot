import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { normalizeEmbeddedPngAlignment } from '../studio/model/model-image-alignment.ts';
import { readStaticGltfImages } from '../studio/model/model-gltf-image.ts';
import { inspectModelImage } from '../studio/model/model-image-inspection.ts';
import { modelPng } from './fixtures/model-png.ts';

const inspector = resolve('target/debug/ai-game-player.exe');
const samples = new Map<number, Buffer>();
for (let width = 1; width <= 128 && samples.size < 4; width++) {
  const png = modelPng(width, 255, 3, [width, 80, 190]);
  samples.set((4 - (png.length % 4)) % 4, png);
}
assert.equal(samples.size, 4);
const readEmbedded = (bytes: Buffer) =>
  readStaticGltfImages(
    {
      buffers: [{ byteLength: bytes.length }],
      bufferViews: [{ buffer: 0, byteLength: bytes.length }],
      images: [{ bufferView: 0, mimeType: 'image/png' }],
    },
    [bytes],
    new Map(),
    inspector,
  )[0];
for (const [count, png] of samples) {
  const padded = Buffer.concat([png, Buffer.alloc(count)]);
  const original = Buffer.from(padded);
  const normalized = normalizeEmbeddedPngAlignment(padded);
  assert.equal(normalized.paddingBytes, count);
  assert.deepEqual(Buffer.from(normalized.bytes), png);
  assert.deepEqual(padded, original);
  const wrapped = Buffer.concat([Buffer.alloc(7), padded, Buffer.alloc(9)]);
  assert.deepEqual(
    Buffer.from(
      normalizeEmbeddedPngAlignment(wrapped.subarray(7, 7 + padded.length))
        .bytes,
    ),
    png,
  );
  const inspected = readEmbedded(padded);
  assert.equal(
    inspected.sha256,
    inspectModelImage(png, 'image/png', inspector).sha256,
  );
  assert.equal(inspected.alignmentPaddingBytes ?? 0, count);
  if (!count) continue;
  assert.throws(() => inspectModelImage(padded, 'image/png', inspector));
  assert.throws(() =>
    readStaticGltfImages(
      { images: [{ uri: 'image.png' }] },
      [],
      new Map([['image.png', padded]]),
      inspector,
    ),
  );
  const badTail = Buffer.from(padded);
  badTail[badTail.length - 1] = 1;
  assert.equal(normalizeEmbeddedPngAlignment(badTail).paddingBytes, 0);
  assert.throws(() => readEmbedded(badTail));
  const tooMuch = Buffer.concat([padded, Buffer.alloc(4)]);
  assert.equal(normalizeEmbeddedPngAlignment(tooMuch).paddingBytes, 0);
  assert.throws(() => readEmbedded(tooMuch));
  const badCrc = Buffer.from(padded);
  badCrc[png.length - 1] ^= 1;
  assert.throws(() => readEmbedded(badCrc));
  const badLength = Buffer.from(padded);
  badLength.writeUInt32BE(0xffffffff, 8);
  assert.equal(normalizeEmbeddedPngAlignment(badLength).paddingBytes, 0);
  assert.throws(() => readEmbedded(badLength));
}
console.log(
  JSON.stringify({
    gate: 'Embedded PNG bounded alignment compatibility',
    paddingCounts: [0, 1, 2, 3],
    standaloneRemainsStrict: true,
    nonzeroExcessAndCorruptRejected: true,
    sourceUnchanged: true,
    result: 'passed',
  }),
);
