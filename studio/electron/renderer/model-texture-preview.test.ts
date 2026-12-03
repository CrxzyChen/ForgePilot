import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { texturePreviewSize } from './model-texture-preview.ts';
import { loadImportedModelTextures } from './model-import-texture-loader.ts';
import { ModelResourceLoader, modelResourceUsage, type ResourceLoadState } from './model-resource-loader.ts';
import type { ModelResourcePreview, ModelResourcePreviewRequest } from '../model-import-preview-requests.ts';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const target = { resourceId: 'mesh:test', expectedArtifactHash: 'a'.repeat(64) };
const bytes = new Uint8Array([1, 2, 3]), hash = createHash('sha256').update(bytes).digest('hex');
const image = { sha256: hash, bytes, mimeType: 'image/png' as const, width: 2048, height: 1024, decodedBytes: 2048 * 1024 * 4, hasTransparency: false };
const texture = { resourceId: 'image:test', imageHash: hash, texCoord: 0, sampler: { wrapS: 10497, wrapT: 10497, minFilter: null, magFilter: null } };
const input = { images: [image], textures: [texture] };
function reply(request: ModelResourcePreviewRequest, images = [image]): ModelResourcePreview {
  return { ...request, artifactHash: request.expectedArtifactHash, preview: { images, draw: {
    textures: images.map((i, n) => ({ ...texture, resourceId: `image:${n}`, imageHash: i.sha256 })),
    geometry: { meshes: [], materials: [] },
  } } } as unknown as ModelResourcePreview;
}

void test('preview dimensions are explicit, proportional and never enlarge a source', () => {
  assert.deepEqual(texturePreviewSize(image), { width: 2048, height: 1024 });
  assert.deepEqual(texturePreviewSize(image, 1024), { width: 1024, height: 512 });
  assert.deepEqual(texturePreviewSize({ width: 3001, height: 37 }, 1024), { width: 750, height: 9 });
  assert.deepEqual(texturePreviewSize({ width: 32, height: 16 }, 1024), { width: 32, height: 16 });
  assert.throws(() => texturePreviewSize(image, 512 as 1024), /精度/);
  assert.throws(() => texturePreviewSize({ width: 4097, height: 1 }, 1024), /源尺寸/);
});

void test('source dimensions/hash are preserved; preview payload still charges original bytes', () => {
  const data = reply({ ...target, requestId: 'test' });
  const original = modelResourceUsage(data), preview = modelResourceUsage(data, 1024);
  assert.equal(preview.payload, original.payload);
  assert.equal(preview.decoded, original.decoded / 4);
  assert.equal(data.preview.images[0].width, 2048);
  assert.equal(data.preview.images[0].sha256, hash);
});

void test('decoder verifies full source before resize, shares bindings and releases source/preview', async () => {
  const saved = globalThis.createImageBitmap, calls: unknown[] = [];
  let closed = 0;
  globalThis.createImageBitmap = (async (source: unknown, options: ImageBitmapOptions) => {
    calls.push([source, options]);
    return { width: source instanceof Blob ? 2048 : options.resizeWidth,
      height: source instanceof Blob ? 1024 : options.resizeHeight, close() { closed++; } };
  }) as typeof createImageBitmap;
  try {
    const data = await loadImportedModelTextures({ ...input, textures: [texture, { ...texture, resourceId: 'image:alias' }] }, new AbortController().signal, 1024);
    assert.equal(calls.length, 2); assert.equal(closed, 1);
    assert.equal(data.bindings.get(texture.resourceId), data.bindings.get('image:alias'));
    assert.equal(data.bindings.get(texture.resourceId)!.width, 1024);
    data.close(); assert.equal(closed, 2);
    const wrong = { ...input, images: [{ ...image, width: 1024, decodedBytes: 1024 * 1024 * 4 }] };
    await assert.rejects(loadImportedModelTextures(wrong, new AbortController().signal, 1024), /解码尺寸/);
    assert.equal(calls.length, 3); assert.equal(closed, 3);
    await assert.rejects(loadImportedModelTextures({ ...input, images: [{ ...image, bytes: new Uint8Array([9]) }] }, new AbortController().signal, 1024), /哈希/);
    assert.equal(calls.length, 3);
  } finally { globalThis.createImageBitmap = saved; }
});

void test('abort while resize is pending closes both the source and the late preview', async () => {
  const saved = globalThis.createImageBitmap, abort = new AbortController();
  let closed = 0;
  globalThis.createImageBitmap = (async (source: unknown) => {
    const full = source instanceof Blob;
    if (!full) abort.abort();
    return { width: full ? 2048 : 1024, height: full ? 1024 : 512, close() { closed++; } };
  }) as typeof createImageBitmap;
  try {
    await assert.rejects(loadImportedModelTextures(input, abort.signal, 1024), /取消/);
    assert.equal(closed, 2);
  } finally { globalThis.createImageBitmap = saved; }
});

void test('changing preview tier retires pending generation; same tier remains cached; refresh retains tier', async () => {
  const jobs: { request: ModelResourcePreviewRequest; resolve: (v: ModelResourcePreview) => void }[] = [];
  let states: ResourceLoadState[] = [], closes = 0;
  const decoded: (number | undefined)[] = [], cancelled: string[] = [];
  const loader = new ModelResourceLoader({ load: request => new Promise(resolve => jobs.push({ request, resolve })), cancel: id => { cancelled.push(id); } }, v => { states = v; }, async (_data, _signal, max) => {
    decoded.push(max); return { bindings: new Map(), close: () => { closes++; } };
  }, 2);
  loader.setTargets([{ ...target, textureMaxSide: 1024 }]);
  loader.setTargets([target]); assert.equal(jobs.length, 2);
  jobs[0].resolve(reply(jobs[0].request)); jobs[1].resolve(reply(jobs[1].request)); await flush();
  assert.deepEqual(decoded, [undefined]); assert.equal(cancelled.length, 1);
  assert.equal(states[0].textureMaxSide, undefined);
  loader.setTargets([target]); assert.equal(jobs.length, 2);
  loader.setTargets([{ ...target, textureMaxSide: 1024 }]); assert.equal(closes, 1);
  jobs[2].resolve(reply(jobs[2].request)); await flush();
  loader.refresh(); jobs[3].resolve(reply(jobs[3].request)); await flush();
  assert.deepEqual(decoded, [undefined, 1024, 1024]);
  assert.equal(states[0].textureMaxSide, 1024);
  loader.dispose(); assert.equal(closes, 3);
});

void test('source scratch is charged alongside retained previews, with retry after release', async () => {
  let states: ResourceLoadState[] = [], decodes = 0;
  const large = { ...image, width: 4096, height: 4096, decodedBytes: 64 * 1024 * 1024 };
  const original = Array.from({ length: 3 }, (_, n) => ({ ...target, resourceId: `mesh:original${n}` }));
  const preview = { ...target, resourceId: 'mesh:preview', textureMaxSide: 1024 as const };
  const loader = new ModelResourceLoader({ load: async request => reply(request,
    request.resourceId === preview.resourceId ? Array.from({ length: 4 }, (_, n) => ({ ...large, sha256: `${n}`.repeat(64) })) : [large]), cancel: () => {} }, v => { states = v; }, async () => {
    decodes++; return { bindings: new Map(), close() {} };
  }, 2);
  loader.setTargets(original); await flush(); assert.equal(decodes, 3);
  loader.setTargets([...original, preview]); await flush();
  assert.match(states.find(x => x.resourceId === preview.resourceId)!.message!, /decoded 256 MiB/);
  assert.equal(decodes, 3, 'scratch must be reserved before decode');
  loader.setTargets([...original.slice(1), preview]); loader.retry(); await flush();
  assert.equal(decodes, 4); assert(states.every(x => x.status === 'ready'));
  loader.dispose();
});

void test('cancelled resize keeps its reservation until the late decoder closes', async () => {
  let states: ResourceLoadState[] = [], closes = 0, decodes = 0;
  let complete: (() => void) | undefined;
  const large = { ...image, width: 4096, height: 4096, decodedBytes: 64 * 1024 * 1024 };
  const originals = [0, 1].map(n => ({ ...target, resourceId: `mesh:original${n}` }));
  const preview = { ...target, resourceId: 'mesh:preview', textureMaxSide: 1024 as const };
  const replacement = { ...preview, expectedArtifactHash: 'b'.repeat(64) };
  const loader = new ModelResourceLoader({ load: async request => reply(request,
    request.resourceId === preview.resourceId ? Array.from({ length: 4 }, (_, n) => ({ ...large, sha256: `${n}`.repeat(64) })) : [large]), cancel() {} }, v => { states = v; }, async () => {
    if (++decodes === 3) await new Promise<void>(resolve => { complete = resolve; });
    let closed = false; return { bindings: new Map(), close() { assert(!closed); closed = true; closes++; } };
  }, 2);
  loader.setTargets(originals); await flush();
  loader.setTargets([...originals, preview]); await flush();assert(complete);
  loader.setTargets([...originals, replacement]); await flush();
  assert.equal(decodes, 3);assert.match(states.find(x => x.resourceId === preview.resourceId)!.message!, /decoded 256 MiB/);
  complete();await flush();assert.equal(closes, 1);
  assert(!states.some(x => x.resourceId === preview.resourceId && x.status === 'ready'));
  loader.retry();await flush();assert.equal(decodes, 4);assert(states.every(x => x.status === 'ready'));
  loader.dispose();assert.equal(closes, 4);
});
