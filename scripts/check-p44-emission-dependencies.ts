import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { modelPng } from './fixtures/model-png.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-emission-dependencies-')),
  root = join(evidence, 'project');
cpSync(resolve('artifacts/p44-scene-LezJMf/project'), root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
const service = new ModelResourceService(
    root,
    resolve('target/debug/ai-game-player.exe'),
  ),
  path = 'models/toon.model.json',
  resourceId = 'mesh:toon',
  imagePath = join(root, 'assets/textures/emission.png'),
  manifestPath = join(root, 'assets/asset-manifest.json');
const original = readFileSync(imagePath),
  manifestSource = readFileSync(manifestPath, 'utf8'),
  sourceHash = modelSourceHash(readFileSync(join(root, path), 'utf8'));
const before = service.query({ path, resourceId });
assert.equal(before.status, 'ready');
assert(
  before.textureDependencies.some((t) => t.resourceId === 'image:emission'),
);
const prepared = service.prepareObservation(path, sourceHash);
try {
  const replacement = modelPng(64, 255, 64, [255, 255, 255]);
  writeFileSync(imagePath, replacement);
  assert.throws(() => service.verifyObservationGuards(prepared.guards));
  assert.throws(
    () => service.prepareObservation(path, sourceHash),
    'Image/manifest mismatch must not silently render',
  );
  const manifest = JSON.parse(manifestSource),
    asset = manifest.assets.find(
      (a: { id: string }) => a.id === 'image:emission',
    );
  asset.bytes = replacement.length;
  asset.sha256 = createHash('sha256').update(replacement).digest('hex');
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const stale = service.query({ path, resourceId });
  assert.notEqual(stale.status, 'ready');
  assert(stale.diagnostics.length > 0);
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        result: 'passed',
        recordedEmissionDependency: true,
        changedObservationRejected: true,
        unregisteredImageRejected: true,
        reimportMakesPublicationStale: true,
        diagnostics: stale.diagnostics,
      },
      null,
      2,
    ),
  );
} finally {
  writeFileSync(imagePath, original);
  writeFileSync(manifestPath, manifestSource);
}
assert.equal(service.query({ path, resourceId }).status, 'ready');
console.log(JSON.stringify({ result: 'passed', evidence, restored: true }));
