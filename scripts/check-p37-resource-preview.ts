import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { startModelResourcePreview, importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';
import { modelPng } from './fixtures/model-png.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const root = mkdtempSync(resolve('artifacts/r6-resource-preview-'));
mkdirSync(join(root, 'assets'));
const player = resolve('target/debug/ai-game-player.exe');
const artifact = exportModelGlb(
  JSON.stringify({
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:preview',
    name: 'Preview',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      {
        id: 'material:red',
        name: 'Red',
        baseColor: [1, 1, 1, 1],
        baseColorTexture: { resourceId: 'image:red' },
      },
    ],
    parts: [
      {
        id: 'part:box',
        name: 'Box',
        parentId: null,
        materialId: 'material:red',
        geometry: { kind: 'box', size: [1, 2, 3] },
        transform: {
          translation: [2, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  }),
  {
    images: new Map([
      ['image:red', { bytes: modelPng(2, 255), mimeType: 'image/png' }],
    ]),
    inspectorExecutable: player,
  },
);
const asset = {
  id: 'mesh:test',
  kind: 'mesh',
  status: 'ready',
  path: 'assets/test.glb',
  sha256: artifact.sha256,
};
const manifestPath = join(root, 'assets/asset-manifest.json');
const setManifest = (assets: unknown[]) =>
  writeFileSync(
    manifestPath,
    JSON.stringify({ schemaVersion: '1.0.0', assets }),
  );
setManifest([asset]);
writeFileSync(join(root, asset.path), artifact.bytes);
const input = {
  kind: 'resource-preview' as const,
  projectRoot: root,
  resourceId: asset.id,
  expectedArtifactHash: artifact.sha256,
  requestId: 'resource_test',
  inspectorExecutable: player,
};
const before = readFileSync(manifestPath);
const preview = buildModelResourcePreview(input);
assert.equal(preview.artifactHash, artifact.sha256);
assert.equal(preview.resourceId, asset.id);
assert.equal(preview.preview.images.length, 1);
assert.equal(preview.preview.draw.geometry.meshes.length, 1);
assert.deepEqual(
  Buffer.from(preview.preview.images[0].bytes),
  modelPng(2, 255),
);
let responsive = false;
setImmediate(() => {
  responsive = true;
});
const task = startModelResourcePreview(input);
const result = await task.result;
assert(responsive, 'Preview blocked host event loop');
assert.deepEqual(result, preview);
if (process.argv.includes('--bundled')) {
  const bundled = await startModelResourcePreview(input, {
    workerUrl: pathToFileURL(
      resolve('dist/electron/import-preview-worker/worker.js'),
    ),
  }).result;
  assert.deepEqual(bundled, preview);
}
assert.equal(importedPreviewProcessCount(), 0);
assert.deepEqual(readFileSync(manifestPath), before);
assert.deepEqual(readFileSync(join(root, asset.path)), artifact.bytes);
assert.deepEqual(readdirSync(root), ['assets']);
assert.throws(
  () =>
    buildModelResourcePreview({
      ...input,
      expectedArtifactHash: '0'.repeat(64),
    }),
  /hash-matched/,
);
setManifest([asset, asset]);
assert.throws(() => buildModelResourcePreview(input), /ambiguous/);
setManifest([{ ...asset, status: 'missing' }]);
assert.throws(() => buildModelResourcePreview(input), /ready/);
setManifest([{ ...asset, path: '../escape.glb' }]);
assert.throws(() => buildModelResourcePreview(input), /路径不安全/);
setManifest([asset]);
// A ready manifest entry does not prove that the physical artifact exists.
// Restore the exact fixture bytes even if the worker unexpectedly accepts it.
const artifactPath = join(root, asset.path);
const missingBackup = `${artifactPath}.missing-test`;
renameSync(artifactPath, missingBackup);
try {
  await assert.rejects(
    startModelResourcePreview(input).result,
    /test\.glb|不存在/,
  );
  assert.equal(importedPreviewProcessCount(), 0);
  assert.deepEqual(
    readFileSync(manifestPath),
    before,
    'Missing files must not rewrite ready metadata.',
  );
} finally {
  renameSync(missingBackup, artifactPath);
}
assert.deepEqual(
  (await startModelResourcePreview(input).result).preview,
  preview.preview,
);
try {
  writeFileSync(artifactPath, Buffer.alloc(0));
  await assert.rejects(startModelResourcePreview(input).result, /size budget/);
  assert.equal(importedPreviewProcessCount(), 0);
} finally {
  writeFileSync(artifactPath, artifact.bytes);
}
assert.deepEqual(
  (await startModelResourcePreview(input).result).preview,
  preview.preview,
);
writeFileSync(join(root, asset.path), Buffer.from('changed'));
await assert.rejects(startModelResourcePreview(input).result, /hash changed/);
writeFileSync(join(root, asset.path), artifact.bytes);
const controller = new AbortController();
controller.abort();
await assert.rejects(
  startModelResourcePreview(input, { signal: controller.signal }).result,
  /cancelled/,
);
assert.equal(importedPreviewProcessCount(), 0);
assert.deepEqual(
  (await startModelResourcePreview(input).result).preview,
  preview.preview,
);
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: player,
});
try {
  assert.deepEqual(
    await registry.readModelResourcePreview(
      input.requestId,
      input.resourceId,
      input.expectedArtifactHash,
    ),
    preview,
  );
  const pending = registry.readModelResourcePreview(
    'dispose_test',
    input.resourceId,
    input.expectedArtifactHash,
  );
  registry.dispose();
  await assert.rejects(pending, /cancelled/);
  await assert.rejects(
    registry.readModelResourcePreview(
      'after_dispose',
      input.resourceId,
      input.expectedArtifactHash,
    ),
    /cancelled/,
  );
} finally {
  registry.dispose();
}
console.log(
  JSON.stringify({
    gate: 'P37 hash-bound resource preview worker',
    readOnly: true,
    eventLoopResponsive: responsive,
    staleAndUnsafeRejected: true,
    cancelRecovery: true,
    physicalMissingAndEmptyArtifactRecovery: true,
    rendererConnected: false,
    result: 'passed',
  }),
);
