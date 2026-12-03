import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { modelPng } from './fixtures/model-png.ts';
import { prepareImportTextureSnapshot, readImportTextureSnapshots } from '../studio/model/model-import-texture-snapshots.ts';
const player = resolve('target/debug/ai-game-player.exe');
const pixels = modelPng(2, 255, 2);
const sha256 = createHash('sha256').update(pixels).digest('hex');
const base = `models/imports/${'1'.repeat(64)}`;
const asset = {
  id: 'asset:paint',
  kind: 'image',
  status: 'ready',
  path: 'assets/paint.png',
  bytes: pixels.length,
  sha256,
  mime: 'image/png',
  source: {
    license: 'CC0-1.0',
    providerId: 'test-provider',
    restrictions: ['Fixture attribution note'],
  },
};
const files = new Map<string, Buffer>([
  ['assets/paint.png', pixels],
  [
    'assets/asset-manifest.json',
    Buffer.from(JSON.stringify({ schemaVersion: '1.0.0', assets: [asset] })),
  ],
]);
let reads: string[] = [];
const read = (path: string, maximum = Infinity) => {
  reads.push(path);
  const bytes = files.get(path);
  assert.ok(bytes, `Unexpected read: ${path}`);
  assert.ok(bytes.length <= maximum, 'Preallocation byte limit');
  return bytes;
};
const reference = { resourceId: asset.id, sha256 };
const prepared = prepareImportTextureSnapshot(reference, base, read, player);
assert.equal(prepared.record.license, 'CC0-1.0');
assert.equal(prepared.record.sourceProvenance.providerId, 'test-provider');
assert.deepEqual(prepared.record.sourceProvenance.restrictions, [
  'Fixture attribution note',
]);
assert.equal(
  prepared.record.manifestSha256,
  createHash('sha256')
    .update(files.get('assets/asset-manifest.json')!)
    .digest('hex'),
);
assert.equal(prepared.guards.length, 2);
const originalManifestBytes = files.get('assets/asset-manifest.json')!;
for (const source of [
  { ...asset.source, license: 42 },
  { ...asset.source, restrictions: [42] },
  { ...asset.source, providerId: 'x'.repeat(4097) },
]) {
  files.set(
    'assets/asset-manifest.json',
    Buffer.from(
      JSON.stringify({
        schemaVersion: '1.0.0',
        assets: [{ ...asset, source }],
      }),
    ),
  );
  assert.throws(
    () => prepareImportTextureSnapshot(reference, base, read, player),
    /license|restrictions|provenance/i,
  );
}
files.set('assets/asset-manifest.json', originalManifestBytes);
assert.equal(
  files.has(prepared.record.projectPath),
  false,
  'Preparation must not write snapshots',
);
files.set(prepared.record.projectPath, prepared.bytes);
files.delete('assets/paint.png');
files.delete('assets/asset-manifest.json');
reads = [];
const budget = { count: 1, bytes: 20, decodedBytes: 16 };
const reopened = readImportTextureSnapshots(
  [prepared.record],
  base,
  read,
  player,
  budget,
);
assert.deepEqual(reads, [prepared.record.projectPath]);
assert.equal(reopened.bindings.get(asset.id)!.has(sha256), true);
assert.equal(reopened.images[0].sha256, sha256);
assert.deepEqual(reopened.images[0].bytes, pixels);
assert.equal(reopened.images[0].decodedBytes, 16);
// Resource identity and content identity are different: aliases may share bytes,
// and an asset may have multiple immutable revisions owned by the same model.
const alias = { ...prepared.record, resourceId: 'asset:paint-alias' };
const nextPixels = modelPng(2, 127, 2);
const nextHash = createHash('sha256').update(nextPixels).digest('hex');
assert.notEqual(nextHash, sha256);
const nextRevision = {
  ...prepared.record,
  sha256: nextHash,
  bytes: nextPixels.length,
  projectPath: `${base}/textures/${nextHash}.png`,
};
files.set(nextRevision.projectPath, nextPixels);
const revisions = readImportTextureSnapshots(
  [prepared.record, alias, nextRevision],
  base,
  read,
  player,
  budget,
);
assert.deepEqual([...revisions.bindings.get(asset.id)!], [sha256, nextHash]);
assert.deepEqual([...revisions.bindings.get(alias.resourceId)!], [sha256]);
assert.deepEqual(
  revisions.images.map((image) => image.sha256),
  [sha256, sha256, nextHash],
);
assert.equal(files.has('assets/paint.png'), false);
assert.equal(files.has('assets/asset-manifest.json'), false);
for (const record of [
  { ...prepared.record, projectPath: '../outside.png' },
  { ...prepared.record, sourcePath: 'assets/../outside.png' },
  { ...prepared.record, manifestSha256: 'invalid' },
  { ...prepared.record, license: '' },
  { ...prepared.record, extra: true },
])
  assert.throws(() =>
    readImportTextureSnapshots([record], base, read, player, budget),
  );
for (const source of [
  { ...budget, count: 256 },
  { ...budget, bytes: 128 * 1024 * 1024 },
  { ...budget, bytes: -1 },
]) {
  reads = [];
  assert.throws(() =>
    readImportTextureSnapshots([prepared.record], base, read, player, source),
  );
  assert.deepEqual(
    reads,
    [],
    'Budget violation must fail before reading image bytes',
  );
}
assert.throws(
  () =>
    readImportTextureSnapshots([prepared.record], base, read, player, {
      ...budget,
      decodedBytes: 256 * 1024 * 1024,
    }),
  /budget/,
);
assert.throws(
  () =>
    readImportTextureSnapshots(
      [prepared.record, prepared.record],
      base,
      read,
      player,
      budget,
    ),
  /Duplicate/,
);
files.set(prepared.record.projectPath, Buffer.alloc(pixels.length));
assert.throws(
  () =>
    readImportTextureSnapshots([prepared.record], base, read, player, budget),
  /integrity/,
);
assert.equal(
  readImportTextureSnapshots(undefined, base, read, player, budget).images
    .length,
  0,
);
console.log(
  'PASS owned imported image snapshots: native decode, provenance, offline reads, exact hashes, metadata/path rejection and combined budgets.',
);
