import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, openSync, ftruncateSync, closeSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { captureChangeSetAssetSource, fingerprintChangeSetAssetSourceAsync } from './asset-source-snapshot.ts';
import { MODEL_SOURCE_SAFETY_BYTES } from '../../model/model-recipe.ts';
import { assertChangeSetSnapshotFileBudget } from './proposal-admission.ts';
const root = mkdtempSync(resolve('artifacts/versioned-authoring-snapshot-'));
for (const name of ['scripts', 'models', 'assets']) mkdirSync(join(root, name));
writeFileSync(join(root, 'scripts/runtime.json'), JSON.stringify({ version: 'game-project/9' }));
const path = 'models/character.model.json';
// Transport fixture only: full semantic model admission is tested separately.
const source = JSON.stringify({ schemaVersion: '1.2.0', generatorVersion: 'forgepilot-static-3' }) + ' '.repeat(64 * 1024 * 1024);
writeFileSync(join(root, path), source);
writeFileSync(join(root, 'assets/character.glb'), 'bounded binary transport fixture');
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const modelHash = sha(source);
const save = (version: string, hash = modelHash) => writeFileSync(join(root, 'assets/asset-manifest.json'), JSON.stringify({schemaVersion:'1.0.0',assets:[{
  id: 'mesh:character', kind:'mesh', status:'ready', path:'assets/character.glb', bytes:32,
  sha256:sha('bounded binary transport fixture'),
  source:{type:'model-recipe', schemaVersion:version, path, modelId:'model:character', sourceHash:hash},
}]}));
await test('registered 1.2 authoring data is streamed with full identity and selected reads', async () => {
  save('1.2.0');
  const snap = captureChangeSetAssetSource(root);
  assert.equal(snap.hashes.get(path), modelHash);
  assert.equal(snap.fingerprint, await fingerprintChangeSetAssetSourceAsync(root));
  assert.equal(sha(snap.readSelected([path]).get(path)!), modelHash);
});
await test('legacy and unknown versions do not acquire the new text transport capacity', async () => {
  for (const version of ['1.1.0', '9.0.0']) {
    save(version);
    assert.throws(() => captureChangeSetAssetSource(root), { code:'CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED' });
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), { code:'CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED' });
  }
});
await test('source hash changes and cancellation still reject', async () => {
  save('1.2.0', '0'.repeat(64));
  assert.throws(() => captureChangeSetAssetSource(root), { code:'NATIVE_RESOURCE_HASH_MISMATCH' });
  await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), { code:'NATIVE_RESOURCE_HASH_MISMATCH' });
  save('1.2.0');
  const abort = new AbortController(); abort.abort(new Error('intentional cancellation'));
  await assert.rejects(fingerprintChangeSetAssetSourceAsync(root, abort.signal), /intentional cancellation/);
});
await test('versioned data safety cap remains enforced before reading oversized payloads', async () => {
  const original = readFileSync(join(root, path));
  const fd = openSync(join(root, path), 'r+');
  try { ftruncateSync(fd, MODEL_SOURCE_SAFETY_BYTES + 1); } finally { closeSync(fd); }
  try {
    assert.throws(() => captureChangeSetAssetSource(root), { code:'CHANGESET_AUTHORING_DATA_INVALID' });
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), { code:'CHANGESET_AUTHORING_DATA_INVALID' });
  } finally { writeFileSync(join(root, path), original); }
});
await test('code and verified resource file counts remain separate and bounded', () => {
  const resources = new Set(Array.from({ length: 24 }, (_, i) => `assets/part-${i}.png`));
  const sourcePaths = Array.from({ length: 16 }, (_, i) => `scripts/code-${i}.ts`);
  assertChangeSetSnapshotFileBudget([...resources, ...sourcePaths], new Set(), resources);
  assert.throws(() => assertChangeSetSnapshotFileBudget([...resources, ...sourcePaths, 'scripts/overflow.ts'], new Set(), resources), { code: 'CHANGESET_FILE_BUDGET_EXCEEDED' });
  const overflow = new Set(Array.from({ length: 513 }, (_, i) => `assets/part-${i}.png`));
  assert.throws(() => assertChangeSetSnapshotFileBudget([...overflow], new Set(), overflow), { code: 'CHANGESET_RESOURCE_FILE_BUDGET_EXCEEDED' });
});
await test('snapshot2 classifies only owned data and preserves descriptor hashes', async () => {
  const directory = mkdtempSync(resolve('artifacts/animation-owned-snapshot-'));
  const put = (path: string, content: string | Buffer) => {
    mkdirSync(dirname(join(directory, path)), { recursive: true }); writeFileSync(join(directory, path), content);
    return { path, bytes: Buffer.byteLength(content), sha256: sha(content) };
  };
  put('scripts/runtime.json', JSON.stringify({ version: 'game-project/9' }));
  const importId = 'import:owned-snapshot', base = `models/imports/animation-${sha(importId).slice(0, 32)}`;
  const row = {
    schemaVersion:'2.0.0', kind:'animation-import-snapshot', importId, animationId:'animation:owned-snapshot',
    source:put(`${base}/source.glb`, Buffer.alloc(30 * 1024 * 1024, 1)),
    mapping:put(`${base}/identities.json`, '{}' + ' '.repeat(18 * 1024 * 1024)),
    animation:put(`${base}/source.animation-source.json`, '{}' + ' '.repeat(22 * 1024 * 1024)), dependencies:[],
  };
  const descriptor = `${base}/animation.import.json`;
  put(descriptor, JSON.stringify(row));
  const snap = captureChangeSetAssetSource(directory);
  assert.equal(snap.fingerprint, await fingerprintChangeSetAssetSourceAsync(directory));
  assert.equal(snap.resourcePaths.size, 3);
  put(descriptor, JSON.stringify({ ...row, animation: { ...row.animation, sha256:'0'.repeat(64) } }));
  assert.throws(() => captureChangeSetAssetSource(directory), { code:'NATIVE_RESOURCE_HASH_MISMATCH' });
  await assert.rejects(fingerprintChangeSetAssetSourceAsync(directory), { code:'NATIVE_RESOURCE_HASH_MISMATCH' });
  put(descriptor, JSON.stringify({ ...row, schemaVersion:'1.1.0', materialMode:'standard-pbr' }));
  assert.throws(() => captureChangeSetAssetSource(directory), { code:'CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED' });
});
