import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { lanternFixtures } from './fixtures/p37-external-lantern.ts';
import { translatedImportSource } from './fixtures/p37-reimport-source.ts';
import { retexturedImportSource } from './fixtures/p37-reimport-texture-source.ts';
import { collectSelectedModelSource } from '../studio/model/model-source-selection.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';

const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const results = [];
for (const format of ['glb', 'gltf', 'obj'] as const) {
  const fixture = lanternFixtures[format];
  for (const [path, expected] of Object.entries(fixture.hashes))
    assert.equal(hash(readFileSync(join(fixture.directory, path))), expected);
  const source = collectSelectedModelSource(
    resolve(fixture.directory, fixture.entry),
  );
  const beforeHashes = [...source.files].map(([path, bytes]) => [
    path,
    hash(bytes),
  ]);
  const input = {
    importId: `import:revision-${format}`,
    sourcePath: source.sourcePath,
    files: source.files,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    materialPolicy: 'base-color-only' as const,
    ...(format === 'obj'
      ? { objSettings: { metersPerUnit: 1, upAxis: 'Y' as const } }
      : {}),
  };
  const before = planGltfImport(input);
  assert(before.document && before.identity.mapping);
  const files = translatedImportSource(source.sourcePath, source.files, 0.25);
  assert.deepEqual(
    [...source.files].map(([path, bytes]) => [path, hash(bytes)]),
    beforeHashes,
  );
  const editedIds = before.identity.mapping.entries
    .filter((entry) => entry.kind === 'part')
    .map((entry) => entry.id);
  const nextInput = {
    ...input,
    files,
    previous: before.identity.mapping,
    editedIds,
  };
  const candidate = planGltfImport(nextInput);
  assert.notEqual(candidate.report.sourceHash, before.report.sourceHash);
  assert.notEqual(candidate.report.snapshotHash, before.report.snapshotHash);
  assert.equal(candidate.report.settingsHash, before.report.settingsHash);
  let after = candidate;
  if (format === 'obj') {
    assert.equal(candidate.identity.status, 'conflict');
    assert.equal(candidate.document, null);
    // Explicit fixture-author choice: corresponding source-key/kind pairs.
    // This is not an automatic production conflict resolver.
    const resolutions = before.identity.mapping.entries
      .filter((entry) => editedIds.includes(entry.id))
      .map((entry) => {
        const target = candidate.report.identityCandidates.find(
          (next) =>
            next.sourceKey === entry.sourceKey && next.kind === entry.kind,
        );
        assert(target);
        return { previousId: entry.id, sourceKey: target.sourceKey };
      });
    after = planGltfImport({ ...nextInput, resolutions });
  }
  assert(after.document && after.identity.mapping);
  assert.equal(after.identity.status, 'ready');
  assert.deepEqual(
    after.identity.mapping.entries.map((entry) => entry.id).sort(),
    before.identity.mapping.entries.map((entry) => entry.id).sort(),
  );
  const originalBounds = buildImportedGeometry(
    'model:revision',
    before.document,
  ).geometry.bounds!;
  const changedBounds = buildImportedGeometry('model:revision', after.document)
    .geometry.bounds!;
  for (const side of ['min', 'max'] as const)
    for (let axis = 0; axis < 3; axis++)
      assert(
        Math.abs(
          changedBounds[side][axis] -
            originalBounds[side][axis] -
            (axis === 0 ? 0.25 : 0),
        ) < 1e-4,
      );
  assert.equal(after.report.triangleCount, before.report.triangleCount);
  assert.deepEqual(
    after.imageSources.map((image) => image.sha256),
    before.imageSources.map((image) => image.sha256),
  );
  results.push({
    format,
    sourceHash: before.report.sourceHash,
    revisedSourceHash: after.report.sourceHash,
    translationX: 0.25,
    originalUnchanged: true,
    sameSemanticIds: true,
    explicitConflictResolution: format === 'obj',
  });
  const textureInput = {
    ...input,
    files: retexturedImportSource(source.sourcePath, source.files),
    previous: before.identity.mapping,
    editedIds: before.identity.mapping.entries.map((entry) => entry.id),
  };
  const textureConflict = planGltfImport(textureInput);
  assert.equal(textureConflict.identity.status, 'conflict');
  assert.equal(textureConflict.document, null);
  // Replaced material content is not silently mapped onto an edited material.
  // The fixture author explicitly identifies the corresponding source entries.
  const textureResolutions = before.identity.mapping.entries.map((entry) => {
    const next = textureConflict.report.identityCandidates.find(
      (candidate) =>
        candidate.kind === entry.kind &&
        candidate.sourceKey === entry.sourceKey,
    );
    assert(next);
    return { previousId: entry.id, sourceKey: next.sourceKey };
  });
  const textured = planGltfImport({
    ...textureInput,
    resolutions: textureResolutions,
  });
  assert(textured.document && textured.identity.mapping);
  assert.equal(textured.identity.status, 'ready');
  assert.notEqual(textured.report.snapshotHash, before.report.snapshotHash);
  assert.equal(textured.report.settingsHash, before.report.settingsHash);
  assert.deepEqual(textured.document.meshes, before.document.meshes);
  assert.deepEqual(
    textured.identity.mapping.entries
      .filter((entry) => entry.kind === 'part')
      .map((entry) => entry.id),
    before.identity.mapping.entries
      .filter((entry) => entry.kind === 'part')
      .map((entry) => entry.id),
  );
  assert.notDeepEqual(
    textured.imageSources.map((image) => image.sha256),
    before.imageSources.map((image) => image.sha256),
  );
  assert.deepEqual(
    [...source.files].map(([path, bytes]) => [path, hash(bytes)]),
    beforeHashes,
  );
}
console.log(
  JSON.stringify({
    gate: 'Pinned external model source revisions',
    results,
    runtime: false,
    packages: false,
    result: 'passed',
  }),
);
