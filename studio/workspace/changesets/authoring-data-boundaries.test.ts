import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { captureChangeSetAssetSource, fingerprintChangeSetAssetSourceAsync } from './asset-source-snapshot.ts';
import { assertChangeSetSnapshotFileBudget } from './proposal-admission.ts';

const artifactRoot = resolve('artifacts');
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
function fixture() {
  const root = mkdtempSync(join(artifactRoot, 'authoring-boundary-'));
  const put = (path: string, value: string | Buffer) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), value);
    return { path, bytes: Buffer.byteLength(value), sha256: sha(value) };
  };
  put('scripts/runtime.json', JSON.stringify({ version: 'game-project/9' }));
  const cleanup = () => {
    assert.equal(dirname(root), artifactRoot);
    assert.match(root.slice(artifactRoot.length + 1), /^authoring-boundary-/u);
    rmSync(root, { recursive: true, force: true });
  };
  const snapshot = (bytes: number) => {
    const importId = 'import:boundary', base = `models/imports/animation-${sha(importId).slice(0, 32)}`;
    const descriptorPath = `${base}/animation.import.json`;
    const value = {
      schemaVersion: '2.0.0', kind: 'animation-import-snapshot', importId,
      animationId: 'animation:boundary',
      source: put(`${base}/source.glb`, Buffer.alloc(bytes)),
      mapping: put(`${base}/identities.json`, '{}'),
      animation: put(`${base}/source.animation-source.json`, '{}'),
      dependencies: [],
    };
    put(descriptorPath, JSON.stringify(value));
    return { value, descriptorPath };
  };
  return { root, put, snapshot, cleanup };
}

await test('small versioned authoring snapshots retain classification and hash checks', async () => {
  const f = fixture();
  try {
    const s = f.snapshot(32);
    let captured = captureChangeSetAssetSource(f.root);
    assert.equal(captured.resourcePaths.size, 3);
    const images = Array.from({ length: 24 }, (_, i) => {
      const entry = f.put(`assets/image-${i}.png`, Buffer.alloc(32, i));
      return { ...entry, id: `image:part-${i}`, kind: 'image', status: 'ready' };
    });
    f.put('assets/asset-manifest.json', JSON.stringify({ schemaVersion: '1.0.0', assets: images }));
    captured = captureChangeSetAssetSource(f.root);
    assert.equal(captured.resourcePaths.size, 27);
    assertChangeSetSnapshotFileBudget(images.map(v => v.path), new Set(), captured.resourcePaths);
    f.put(s.descriptorPath, JSON.stringify({ ...s.value, animation: { ...s.value.animation, sha256: '0'.repeat(64) } }));
    assert.throws(() => captureChangeSetAssetSource(f.root), { code: 'NATIVE_RESOURCE_HASH_MISMATCH' });
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(f.root), { code: 'NATIVE_RESOURCE_HASH_MISMATCH' });
  } finally { f.cleanup(); }
});

await test('owned snapshot2 binary does not waive live catalog binary limits', async () => {
  const f = fixture();
  try {
    const s = f.snapshot(64 * 1024 * 1024 + 1);
    // The immutable import envelope has its own 128 MiB source limit.
    assert.equal(captureChangeSetAssetSource(f.root).resourcePaths.size, 3);
    f.put('scripts/runtime.json', JSON.stringify({ version: 'game-project/9', resource_catalog: 'assets/runtime.json' }));
    f.put('assets/runtime.json', JSON.stringify({ version: 'native-resource-catalog/3', resources: [{
      id: 'mesh:live', kind: 'mesh', projectPath: s.value.source.path, sourceHash: s.value.source.sha256,
    }] }));
    assert.throws(() => captureChangeSetAssetSource(f.root), { code: 'CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED' });
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(f.root), { code: 'CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED' });
  } finally { f.cleanup(); }
});
