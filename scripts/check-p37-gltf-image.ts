import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { modelPng } from './fixtures/model-png.ts';
import { modelDependencyPath, readStaticGltfImages } from '../studio/model/model-gltf-image.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const executable = resolve(
  'target/debug',
  process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
);
const png = modelPng(2, 255);
const dependencies = new Map([['textures/底色 red.png', png]]);
const external = { images: [{ uri: 'textures/%E5%BA%95%E8%89%B2%20red.png' }] };
const [image] = readStaticGltfImages(external, [], dependencies, executable);
assert.equal(image.dependencyPath, 'textures/底色 red.png');
assert.equal(image.width, 2);
assert.equal(image.mimeType, 'image/png');
const padded = Buffer.concat([Buffer.alloc(7), png, Buffer.alloc(5)]);
const embedded = {
  buffers: [{ byteLength: padded.length }],
  bufferViews: [{ buffer: 0, byteOffset: 7, byteLength: png.length }],
  images: [{ bufferView: 0, mimeType: 'image/png' }],
};
const [inside] = readStaticGltfImages(
  embedded,
  [padded],
  new Map(),
  executable,
);
assert.equal(inside.sha256, image.sha256);
assert.deepEqual(inside.bytes, png);
assert.equal(inside.dependencyPath, null);
assert.deepEqual(readStaticGltfImages({}, [], new Map(), executable), []);
for (const uri of [
  '../a.png',
  '/a.png',
  'C:/a.png',
  '\\\\host\\a.png',
  'https://host/a.png',
  'file:a.png',
  'data:image/png;base64,AA==',
  '%2e%2e/a.png',
  'a%2Fb.png',
  'a%5Cb.png',
  '%252e/a.png',
  'a%00.png',
  'a%3Ab.png',
  'a%23b.png',
  'x//y.png',
  './x.png',
  'con.png',
  'x/NUL',
  'x. /y.png',
  'x%20',
  'a%',
])
  assert.throws(() => modelDependencyPath(uri), ModelDocumentError, uri);
assert.equal(modelDependencyPath('textures/a%20b.png'), 'textures/a b.png');
for (const document of [
  { images: null },
  { images: [{ uri: 'missing.png' }] },
  { images: [{ uri: 'textures/底色 red.png', bufferView: 0 }] },
  { ...embedded, images: [{ bufferView: 0 }] },
  { ...embedded, bufferViews: [{ buffer: 0, byteLength: padded.length + 1 }] },
  {
    ...embedded,
    bufferViews: [{ buffer: 0, byteLength: png.length, byteOffset: null }],
  },
  {
    ...embedded,
    bufferViews: [{ buffer: 0, byteLength: png.length, byteStride: 4 }],
  },
  { ...embedded, images: [{ bufferView: -1, mimeType: 'image/png' }] },
  {
    ...embedded,
    images: [{ bufferView: 0, mimeType: 'image/png', extensions: {} }],
  },
])
  assert.throws(
    () => readStaticGltfImages(document, [padded], dependencies, executable),
    ModelDocumentError,
  );
assert.throws(
  () =>
    readStaticGltfImages(
      {},
      [],
      new Map([
        ['a.png', png],
        ['A.png', png],
      ]),
      executable,
    ),
  ModelDocumentError,
);
assert.throws(
  () => readStaticGltfImages({}, [], new Map([['../a.png', png]]), executable),
  ModelDocumentError,
);
assert.throws(
  () =>
    readStaticGltfImages(
      { images: [{ uri: 'textures/底色 red.png', mimeType: 'image/jpeg' }] },
      [],
      dependencies,
      executable,
    ),
  { code: 'MODEL_IMAGE_MIME_MISMATCH' },
);
assert.throws(
  () =>
    readStaticGltfImages({}, [], new Map([['\ud800.png', png]]), executable),
  ModelDocumentError,
);
assert.throws(
  () =>
    readStaticGltfImages(
      {},
      [],
      new Map([
        ['é.png', png],
        ['e\u0301.png', png],
      ]),
      executable,
    ),
  ModelDocumentError,
);
const full = modelPng(4096, 255, 4096);
const four = {
  images: Array.from({ length: 4 }, () => ({ uri: 'large.png' })),
};
const largeDependencies = new Map([['large.png', full]]);
assert.equal(
  readStaticGltfImages(four, [], largeDependencies, executable).reduce(
    (sum, value) => sum + value.decodedBytes,
    0,
  ),
  256 * 1024 * 1024,
);
assert.throws(
  () =>
    readStaticGltfImages(
      { images: [...four.images, { uri: 'large.png' }] },
      [],
      largeDependencies,
      executable,
    ),
  (error: unknown) =>
    error instanceof ModelDocumentError &&
    error.diagnostic.path === '/images' &&
    error.message.includes('Decoded texture budget'),
);
console.log(
  'P37 staged glTF image resolution: native embedded/external decoding, hashes, paths, missing dependencies and buffer bounds passed.',
);
