import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareSceneEntry } from './build-scene-entry.ts';

void test('scene entry is optional and a change during the build invalidates publication', t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-scene-entry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'build'));
  const packageData: Record<string, unknown> = {};
  const legacy = prepareSceneEntry(root, packageData);
  legacy.stagedMesh('assets/meadow.glb', join(root, 'never-read'));
  assert.equal(packageData.sceneEntry, undefined);
  const file = join(root, 'build', 'scene-entry.json');
  writeFileSync(file, JSON.stringify({ version: 'scene-entry-region/1', radiusMeters: 120 }));
  assert.throws(() => legacy.recheck(), /BUILD_REVISION_CONFLICT/);
  const current = prepareSceneEntry(root, packageData);
  assert.deepEqual(packageData, {
    sceneEntry: { version: 'scene-entry-region/1', radiusMeters: 120, bounds: Object.create(null) },
  });
  current.recheck();
  writeFileSync(file, JSON.stringify({ version: 'scene-entry-region/1', radiusMeters: 0 }));
  assert.throws(() => current.recheck(), /BUILD_REVISION_CONFLICT/);
  assert.throws(() => prepareSceneEntry(root, {}), /SCENE_ENTRY_POLICY/);
});
