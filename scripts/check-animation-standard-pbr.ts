import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { animationPlayerGlb } from './fixtures/animation-player-glb.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { prepareAnimationImportSnapshot } from '../studio/animation/animation-import-snapshot.ts';
import { rebuildAnimationImport } from '../studio/animation/animation-import-query.ts';
import { planAnimationModel } from '../studio/animation/animation-model-plan.ts';
import { AnimationImportService } from '../studio/animation/animation-import-service.ts';
const { document, binary } = readGlbContainer(animationPlayerGlb());
const views = document.bufferViews as Record<string, unknown>[];
const accessors = document.accessors as Record<string, unknown>[];
const uv = Buffer.alloc(24);
[0, 0, 1, 0, 0, 1].forEach((v, i) => uv.writeFloatLE(v, i * 4));
const png = modelPng(2, 255, 2, [128, 128, 255]);
views.push({ buffer: 0, byteOffset: binary!.length, byteLength: uv.length });
accessors.push({
  bufferView: views.length - 1,
  componentType: 5126,
  count: 3,
  type: 'VEC2',
});
const meshes = document.meshes as {
  primitives: { attributes: Record<string, number> }[];
}[];
meshes[0].primitives[0].attributes.TEXCOORD_0 = accessors.length - 1;
views.push({
  buffer: 0,
  byteOffset: binary!.length + uv.length,
  byteLength: png.length,
});
document.images = [{ bufferView: views.length - 1, mimeType: 'image/png' }];
document.textures = [{ source: 0 }];
document.materials = [
  {
    pbrMetallicRoughness: {
      metallicFactor: 0.7,
      roughnessFactor: 0.4,
      baseColorTexture: { index: 0 },
      metallicRoughnessTexture: { index: 0 },
    },
    normalTexture: { index: 0, scale: 0.5 },
  },
];
const data = Buffer.concat([binary!, uv, png]);
document.buffers = [{ byteLength: data.length }];
const raw = Buffer.from(JSON.stringify(document));
const json = Buffer.alloc(Math.ceil(raw.length / 4) * 4, 32);
raw.copy(json);
const bin = Buffer.alloc(Math.ceil(data.length / 4) * 4);
data.copy(bin);
const bytes = Buffer.alloc(28 + json.length + bin.length);
bytes.writeUInt32LE(0x46546c67, 0);
bytes.writeUInt32LE(2, 4);
bytes.writeUInt32LE(bytes.length, 8);
bytes.writeUInt32LE(json.length, 12);
bytes.writeUInt32LE(0x4e4f534a, 16);
json.copy(bytes, 20);
bytes.writeUInt32LE(bin.length, 20 + json.length);
bytes.writeUInt32LE(0x004e4942, 24 + json.length);
bin.copy(bytes, 28 + json.length);
const input = {
  bytes,
  importId: 'import:standard-animation-pbr',
  animationId: 'animation:standard-pbr',
  meshResourceId: 'mesh:standard-pbr',
  ticksPerSecond: 60,
  missingNormals: 'generate-flat' as const,
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
};
const legacy = prepareAnimationImportSnapshot(input);
assert.equal(legacy.bundle!.descriptor.schemaVersion, '1.0.0');
const oldModel = planAnimationModel({
  imported: legacy.plan.result!,
  modelId: 'model:legacy',
  name: 'Legacy',
});
assert.equal(oldModel.model, null);
assert(oldModel.limitations.includes('METALLIC_ROUGHNESS'));
const current = prepareAnimationImportSnapshot({
  ...input,
  materialMode: 'standard-pbr',
});
assert.equal(current.bundle!.descriptor.schemaVersion, '1.1.0');
const model = planAnimationModel({
  imported: current.plan.result!,
  modelId: 'model:pbr',
  name: 'PBR',
});
assert(model.model);
assert.deepEqual(model.limitations, []);
assert.deepEqual(model.model.materials[0].pbr, {
  metallic: 0.7,
  roughness: 0.4,
});
assert(model.model.materials[0].baseColorTexture);
assert(model.model.materials[0].metallicRoughnessTexture);
assert.equal(model.model.materials[0].normalTexture!.scale, 0.5);
for (const snapshot of [legacy, current]) {
  const root = mkdtempSync(resolve('artifacts/animation-pbr-'));
  for (const f of snapshot.bundle!.files) {
    const p = join(root, f.path);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, f.content);
  }
  const rebuilt = rebuildAnimationImport(
    root,
    {
      descriptorPath: snapshot.bundle!.descriptorPath,
      expectedDescriptorHash: snapshot.bundle!.descriptorHash,
    },
    input.inspectorExecutable,
  );
  assert.deepEqual(rebuilt.report.source, snapshot.plan.result!.source);
  const staged = 'candidate.glb';
  writeFileSync(join(root, staged), bytes);
  assert.throws(
    () =>
      new AnimationImportService(root).inspect({
        sourcePath: staged,
        importId: input.importId,
        animationId: input.animationId,
        modelId: 'model:pbr',
        resourceId: input.meshResourceId,
        name: 'PBR',
        ticksPerSecond: 60,
        missingNormals: 'generate-flat',
        materialMode: 'unknown',
      }),
    (error: unknown) =>
      error instanceof Error &&
      'diagnostic' in error &&
      (error.diagnostic as { path: string }).path === '/materialMode',
  );
}
assert.deepEqual(
  prepareAnimationImportSnapshot(input),
  legacy,
  'Legacy snapshot is unchanged',
);
console.log(
  'PASS: legacy replay, versioned PBR replay, factors and three texture channels, explicit mode admission.',
);
