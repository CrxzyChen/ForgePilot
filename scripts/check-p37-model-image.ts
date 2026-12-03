import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { modelPng as png } from './fixtures/model-png.ts';
import { createHash } from 'node:crypto';
import { inspectModelImage, inspectModelImageAsync } from '../studio/model/model-image-inspection.ts';

const executable = resolve(
  'target/debug',
  process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
);
const bytes = png(2, 128);
assert.deepEqual(
  await inspectModelImageAsync(bytes, 'image/png', executable),
  inspectModelImage(bytes, 'image/png', executable),
);
await assert.rejects(inspectModelImageAsync(bytes, 'image/jpeg', executable), {
  code: 'MODEL_IMAGE_MIME_MISMATCH',
});
await assert.rejects(
  inspectModelImageAsync(bytes, 'image/png', executable, AbortSignal.abort()),
  { code: 'MODEL_IMAGE_DECODE_FAILED' },
);
const abort = new AbortController();
const cancelled = inspectModelImageAsync(
  bytes,
  'image/png',
  executable,
  abort.signal,
);
abort.abort();
await assert.rejects(cancelled, { code: 'MODEL_IMAGE_DECODE_FAILED' });
assert.deepEqual(inspectModelImage(bytes, 'image/png', executable), {
  mimeType: 'image/png',
  width: 2,
  height: 1,
  decodedBytes: 8,
  hasTransparency: true,
  sha256: createHash('sha256').update(bytes).digest('hex'),
});
assert.equal(
  inspectModelImage(png(1, 255), 'image/png', executable).hasTransparency,
  false,
);
assert.throws(() => inspectModelImage(bytes, 'image/jpeg', executable), {
  code: 'MODEL_IMAGE_MIME_MISMATCH',
});
assert.throws(() => inspectModelImage(bytes, 'image/webp', executable), {
  code: 'MODEL_IMAGE_MIME_INVALID',
});
assert.throws(
  () => inspectModelImage(Buffer.alloc(0), 'image/png', executable),
  { code: 'MODEL_IMAGE_SIZE_INVALID' },
);
assert.throws(
  () => inspectModelImage(png(4097, 255), 'image/png', executable),
  { code: 'MODEL_IMAGE_DECODE_FAILED' },
);
assert.throws(
  () =>
    inspectModelImage(
      bytes.subarray(0, bytes.length - 12),
      'image/png',
      executable,
    ),
  { code: 'MODEL_IMAGE_DECODE_FAILED' },
);
const corrupt = Buffer.from(bytes);
corrupt[45] ^= 0xff;
assert.throws(() => inspectModelImage(corrupt, 'image/png', executable), {
  code: 'MODEL_IMAGE_DECODE_FAILED',
});
assert.throws(
  () =>
    inspectModelImage(
      bytes,
      'image/png',
      resolve('missing-model-image-inspector.exe'),
    ),
  { code: 'MODEL_IMAGE_DECODE_FAILED' },
);
console.log(
  'P37 native image bridge: real pixel decode, alpha, hash, MIME, corruption and dimension limits passed.',
);
