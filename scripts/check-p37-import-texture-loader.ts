import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { modelPng } from './fixtures/model-png.ts';
import { loadImportedModelTextures } from '../studio/electron/renderer/model-import-texture-loader.ts';

const bytes = modelPng(2, 255);
const sha256 = createHash('sha256').update(bytes).digest('hex');
const input = {
  images: [
    {
      bytes: new Uint8Array(bytes),
      sha256,
      mimeType: 'image/png' as const,
      width: 2,
      height: 1,
      decodedBytes: 8,
      hasTransparency: false,
    },
  ],
  textures: [
    {
      resourceId: 'image:first',
      imageHash: sha256,
      sampler: { wrapS: 10497, wrapT: 10497, minFilter: null, magFilter: null },
      texCoord: 0,
    },
    {
      resourceId: 'image:second',
      imageHash: sha256,
      sampler: { wrapS: 33071, wrapT: 33071, minFilter: null, magFilter: null },
      texCoord: 0,
    },
  ],
};
let created = 0,
  closed = 0,
  wrongSize = false;
let onDecode = () => {};
const original = globalThis.createImageBitmap;
globalThis.createImageBitmap = (async () => {
  created++;
  onDecode();
  return {
    width: wrongSize ? 3 : 2,
    height: 1,
    close() {
      closed++;
    },
  };
}) as typeof createImageBitmap;
try {
  const loaded = await loadImportedModelTextures(
    input,
    new AbortController().signal,
  );
  assert.equal(created, 1);
  assert.equal(
    loaded.bindings.get('image:first'),
    loaded.bindings.get('image:second'),
  );
  loaded.close();
  assert.equal(closed, 1);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(loadImportedModelTextures(input, abort.signal), /取消/);
  const during = new AbortController();
  onDecode = () => during.abort();
  await assert.rejects(loadImportedModelTextures(input, during.signal), /取消/);
  assert.equal(closed, 2);
  onDecode = () => {};
  wrongSize = true;
  await assert.rejects(
    loadImportedModelTextures(input, new AbortController().signal),
    /尺寸/,
  );
  assert.equal(closed, 3);
  wrongSize = false;
  for (const invalid of [
    { ...input, images: [] },
    { ...input, images: [input.images[0], input.images[0]] },
    { ...input, images: [{ ...input.images[0], width: 4097 }] },
    { ...input, images: [{ ...input.images[0], decodedBytes: 1 }] },
    {
      ...input,
      images: [{ ...input.images[0], bytes: new Uint8Array([1, 2]) }],
    },
  ])
    await assert.rejects(
      loadImportedModelTextures(invalid, new AbortController().signal),
    );
  assert.equal(
    created,
    3,
    'Invalid metadata/content must fail before browser decode.',
  );
  const empty = await loadImportedModelTextures(
    { images: [], textures: [] },
    new AbortController().signal,
  );
  assert.equal(empty.bindings.size, 0);
  empty.close();
  console.log(
    'PASS imported bitmap hash/budget/metadata validation, sampler alias deduplication, cancellation and failed decoder cleanup.',
  );
} finally {
  globalThis.createImageBitmap = original;
}
