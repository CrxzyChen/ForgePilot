import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { startModelResourcePreview, importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';

const base = resolve('artifacts/r10-native-resource-preview-v2');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'run-'));
for (const dir of ['assets', 'scripts']) mkdirSync(join(root, dir));
const files = [
  'docs/testing/R10-NATIVE-GLB-PREVIEW-v2.json',
  'studio/model/model-resource-preview.ts',
  'studio/compiler/native-resource-catalog.ts',
  'scripts/check-r10-native-resource-preview.ts',
];
const digest = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const hashes = Object.fromEntries(
  files.map((f) => [f, digest(readFileSync(f))]),
);
const player = resolve('target/debug/ai-game-player.exe');
const artifact = exportModelGlb(
  JSON.stringify({
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:fixture',
    name: 'Fixture',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      { id: 'material:plain', name: 'Plain', baseColor: [1, 1, 1, 1] },
    ],
    parts: [
      {
        id: 'part:box',
        name: 'Box',
        parentId: null,
        materialId: 'material:plain',
        geometry: { kind: 'box', size: [1, 2, 3] },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  }),
  { images: new Map(), inspectorExecutable: player },
);
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
writeFileSync(join(root, 'assets/mesh.glb'), artifact.bytes);
const resource = {
  id: 'fixture:mesh',
  kind: 'mesh',
  projectPath: 'assets/mesh.glb',
  sourceHash: artifact.sha256,
};
put('scripts/runtime.json', {
  version: 'game-project/7',
  resource_catalog: 'assets/native-resources.json',
});
const catalog = { version: 'native-resource-catalog/1', resources: [resource] };
put('assets/native-resources.json', catalog);
// Legacy record must never take precedence in a native project.
put('assets/asset-manifest.json', {
  assets: [
    {
      id: resource.id,
      kind: 'mesh',
      status: 'ready',
      path: 'missing.glb',
      sha256: artifact.sha256,
    },
  ],
});
const input = {
  kind: 'resource-preview' as const,
  projectRoot: root,
  resourceId: resource.id,
  expectedArtifactHash: artifact.sha256,
  requestId: 'native_resource_test',
  inspectorExecutable: player,
};
let responsive = false;
setImmediate(() => {
  responsive = true;
});
const result = await startModelResourcePreview(input).result;
assert(responsive);
assert.equal(result.artifactHash, artifact.sha256);
assert.equal(result.preview.draw.geometry.meshes.length, 1);
assert.equal(result.path, resource.projectPath);
assert.equal(result.sourceReads.files, 3);
assert.equal(result.sourceReads.artifactBytes, artifact.bytes.length);
assert.equal(importedPreviewProcessCount(), 0);
await assert.rejects(
  startModelResourcePreview({ ...input, expectedArtifactHash: '0'.repeat(64) })
    .result,
  /hash-matched/u,
);
put('assets/native-resources.json', { ...catalog, resources: [] });
await assert.rejects(startModelResourcePreview(input).result, /declared/u);
put('assets/native-resources.json', catalog);
const corrupt = Buffer.from(artifact.bytes);
corrupt[corrupt.length - 1] ^= 1;
writeFileSync(join(root, resource.projectPath), corrupt);
await assert.rejects(startModelResourcePreview(input).result, /hash changed/u);
writeFileSync(join(root, resource.projectPath), artifact.bytes);
assert.deepEqual(
  (await startModelResourcePreview(input).result).preview,
  result.preview,
);
// A preview consumes only its selected artifact; unrelated missing content is
// still rejected by full project admission, tested separately by the catalog gate.
put('assets/native-resources.json', {
  ...catalog,
  resources: [
    resource,
    {
      ...resource,
      id: 'fixture:unrelated',
      projectPath: 'assets/not-loaded.glb',
    },
  ],
});
assert.deepEqual(
  (await startModelResourcePreview(input).result).preview,
  result.preview,
);
await assert.rejects(
  startModelResourcePreview({ ...input, resourceId: 'fixture:unrelated' })
    .result,
);
put('assets/native-resources.json', catalog);
const controller = new AbortController();
controller.abort();
await assert.rejects(
  startModelResourcePreview(input, { signal: controller.signal }).result,
);
assert.equal(importedPreviewProcessCount(), 0);
for (const f of files) assert.equal(digest(readFileSync(f)), hashes[f]);
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      hashesVerified: true,
      artifactHash: artifact.sha256,
      sourceReads: result.sourceReads,
      responsive,
      processes: importedPreviewProcessCount(),
      scope:
        'native GLB preview worker resolution, hash admission, failure recovery and pre-aborted request; not viewport or active-load cancellation',
    },
    null,
    2,
  ),
);
console.log(`PASS native resource preview ${root}`);
