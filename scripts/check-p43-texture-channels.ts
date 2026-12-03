import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startModelResourcePreview } from '../studio/model/model-import-preview-executor.ts';
import { exportModelGlb, exportImportedModelGlb } from '../studio/model/model-glb.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { ALL_MATERIAL_TEXTURE_CHANNELS, materialTextureIds } from '../studio/model/material-textures.ts';
import { modelPng } from './fixtures/model-png.ts';

// Fresh non-character surface; no historical artifact or provider required.
const evidence = evidenceRun('p43-texture-channels');
const player = resolve('target/debug/ai-game-player.exe');
const channels = ALL_MATERIAL_TEXTURE_CHANNELS;
const images = new Map(
  channels.map((channel, index) => [
    `image:${channel.toLowerCase()}`,
    {
      bytes: modelPng(4, 255, 4, [32 + index * 40, 128, 240 - index * 30]),
      mimeType: 'image/png' as const,
    },
  ]),
);
const material = {
  id: 'material:surface',
  name: 'All channels',
  baseColor: [1, 1, 1, 1],
  pbr: { metallic: 0.7, roughness: 0.4 },
  emissiveFactor: [0.1, 0.2, 0.3],
  ...Object.fromEntries(
    channels.map((channel) => [
      channel,
      {
        resourceId: `image:${channel.toLowerCase()}`,
        ...(channel === 'normalTexture' ? { scale: 0.5 } : {}),
        ...(channel === 'occlusionTexture' ? { strength: 0.6 } : {}),
      },
    ]),
  ),
};
const source = JSON.stringify({
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:channel-surface',
  name: 'Channel surface',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [material],
  parts: [
    {
      id: 'part:surface',
      name: 'Surface',
      parentId: null,
      materialId: material.id,
      geometry: { kind: 'plane', size: [2, 2] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
const plan = (bytes: Buffer) =>
  planGltfImport({
    importId: 'import:channels',
    sourcePath: 'surface.glb',
    files: new Map([['surface.glb', bytes]]),
    inspectorExecutable: player,
    materialPolicy: 'strict',
  });
const exported = exportModelGlb(source, {
  images,
  inspectorExecutable: player,
});
const imported = plan(exported.bytes);
assert.equal(imported.report.compatibility, 'supported');
assert(imported.document);
const document = imported.document;
const snapshots = new Map(
  [...images.values()].map((image) => [
    createHash('sha256').update(image.bytes).digest('hex'),
    image,
  ]),
);
for (const [index, channel] of channels.entries()) {
  const map = document.materials[0][channel];
  assert(map, channel);
  const image = images.get(`image:${channel.toLowerCase()}`)!;
  assert.equal(
    map.imageHash,
    createHash('sha256').update(image.bytes).digest('hex'),
    channel,
  );
  map.sampler = {
    wrapS: index % 2 ? 33071 : 10497,
    wrapT: index % 2 ? 33648 : 33071,
    minFilter: index % 2 ? 9728 : 9729,
    magFilter: index % 2 ? 9729 : 9728,
  };
}
const before = JSON.stringify(document);
const draw = buildImportedGeometry('model:channels', document);
assert.equal(draw.textures.length, 5);
assert.equal(materialTextureIds(draw.geometry.materials[0]).length, 5);
assert(draw.geometry.meshes[0].tangents?.length);
const reexport = (inputImages = snapshots) =>
  exportImportedModelGlb({
    modelId: 'model:channels',
    name: 'Channels',
    sourceHash: '0'.repeat(64),
    document,
    images: inputImages,
    inspectorExecutable: player,
  });
const roundtrip = reexport();
const again = plan(roundtrip.bytes);
assert(again.document);
for (const channel of channels)
  assert.deepEqual(
    again.document.materials[0][channel],
    document.materials[0][channel],
    channel,
  );
assert.deepEqual(again.document.materials[0].pbr, document.materials[0].pbr);
assert.deepEqual(
  again.document.materials[0].emissiveFactor,
  document.materials[0].emissiveFactor,
);
for (const channel of channels) {
  const missingSource = new Map(images);
  missingSource.delete(`image:${channel.toLowerCase()}`);
  assert.throws(
    () =>
      exportModelGlb(source, {
        images: missingSource,
        inspectorExecutable: player,
      }),
    /Missing resolved texture/,
  );
  const missingImport = new Map(snapshots);
  const hash = document.materials[0][channel]!.imageHash;
  missingImport.delete(hash);
  assert.throws(() => reexport(missingImport), /image|texture/i);
  const tampered = new Map(snapshots);
  tampered.set(hash, {
    ...snapshots.get(hash)!,
    bytes: Buffer.from('not the owned image'),
  });
  assert.throws(() => reexport(tampered), /image|texture/i);
}
const noUv = structuredClone(document);
Reflect.deleteProperty(noUv.meshes[0].geometry, 'uvs');
assert.throws(() => buildImportedGeometry('model:channels', noUv), /UV0/);
for (const channel of channels) {
  for (const patch of [
    { wrapS: 12345 },
    { wrapT: '10497' },
    { minFilter: 0 },
    { magFilter: 9987 },
    { minFilter: undefined },
    { magFilter: NaN },
  ]) {
    const invalid = structuredClone(document);
    Object.assign(invalid.materials[0][channel]!.sampler, patch);
    assert.throws(
      () => buildImportedGeometry('model:channels', invalid),
      /sampler/i,
    );
  }
  for (const minFilter of [null, 9728, 9729, 9984, 9985, 9986, 9987]) {
    const valid = structuredClone(document);
    valid.materials[0][channel]!.sampler.minFilter = minFilter;
    assert.doesNotThrow(() => buildImportedGeometry('model:channels', valid));
  }
}
assert.equal(
  JSON.stringify(document),
  before,
  'Derived operations mutated the source',
);
writeFileSync(join(evidence, 'surface.model.json'), source);
writeFileSync(join(evidence, 'surface.glb'), roundtrip.bytes);
let bundledWorker = false;
if (process.argv.includes('--bundled')) {
  const root = join(evidence, 'project');
  mkdirSync(join(root, 'assets'), { recursive: true });
  const hash = createHash('sha256').update(roundtrip.bytes).digest('hex');
  writeFileSync(join(root, 'assets/surface.glb'), roundtrip.bytes);
  writeFileSync(
    join(root, 'assets/asset-manifest.json'),
    JSON.stringify({
      schemaVersion: '1.0.0',
      assets: [
        {
          id: 'mesh:channels',
          kind: 'mesh',
          status: 'ready',
          sha256: hash,
          path: 'assets/surface.glb',
        },
      ],
    }),
  );
  const prepared = await startModelResourcePreview(
    {
      kind: 'resource-preview',
      projectRoot: root,
      resourceId: 'mesh:channels',
      expectedArtifactHash: hash,
      requestId: 'all-channels',
      inspectorExecutable: player,
    },
    {
      workerUrl: pathToFileURL(
        resolve('dist/electron/import-preview-worker/worker.js'),
      ),
    },
  ).result;
  assert.equal(prepared.preview.draw.textures.length, 5);
  assert.equal(prepared.preview.images.length, 5);
  for (const channel of channels)
    assert(prepared.preview.draw.geometry.materials[0][channel], channel);
  assert.deepEqual(
    prepared.preview.draw.textures.map((t) => t.sampler),
    draw.textures.map((t) => t.sampler),
  );
  bundledWorker = true;
}
const result = {
  result: 'passed',
  evidence,
  channels,
  simultaneousChannels: true,
  samplerRoundtrip: true,
  perChannelMissingAndTamperedRejected: true,
  sourceUnchanged: true,
  bundledWorker,
  gpuRendering: false,
  copilotAuthored: false,
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
