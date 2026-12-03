import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/model-recipe.schema.json' with { type: 'json' };
import { modelPng } from '../../scripts/fixtures/model-png.ts';
import type { MaterialTextureSampler } from '../contracts/material-source.ts';
import type { ModelRecipe } from './model-types.ts';
import { parseModelRecipe } from './model-recipe.ts';
import { exportModelGlb } from './model-glb.ts';
import { applyModelOperations } from './model-commands.ts';
import { DEFAULT_RECIPE_SAMPLER, gltfMaterialSampler } from './material-sampler.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { readGlbContainer } from './model-glb-container.ts';
import { planAnimationGlb } from '../animation/animation-glb-plan.ts';
import { planAnimationModel } from '../animation/animation-model-plan.ts';

const channels = ['baseColorTexture', 'normalTexture', 'emissiveTexture', 'metallicRoughnessTexture', 'occlusionTexture'] as const;
const samplers: MaterialTextureSampler[] = [
  { wrapS: 10497, wrapT: 10497, minFilter: 9987, magFilter: 9729 },
  { wrapS: 33071, wrapT: 10497, minFilter: 9729, magFilter: 9729 },
  { wrapS: 33648, wrapT: 33071, minFilter: 9728, magFilter: 9728 },
  { wrapS: 10497, wrapT: 33648, minFilter: null, magFilter: null },
  { wrapS: 33071, wrapT: 33071, minFilter: 9984, magFilter: 9729 },
];
function recipe(): ModelRecipe {
  const material: ModelRecipe['materials'][number] = {
    id: 'material:surface', name: 'Surface', baseColor: [1, 1, 1, 1], pbr: { metallic: 0.5, roughness: 0.8 }, emissiveFactor: [0.1, 0.1, 0.1],
  };
  channels.forEach((channel, index) => {
    const reference = { resourceId: 'image:shared', sampler: { ...samplers[index]! } };
    if (channel === 'normalTexture') material.normalTexture = { ...reference, scale: 1 };
    else if (channel === 'occlusionTexture') material.occlusionTexture = { ...reference, strength: 1 };
    else material[channel] = reference;
  });
  return {
    schemaVersion: '1.2.0', generatorVersion: 'forgepilot-static-3', modelId: 'model:samplers', name: 'Sampler fixture', units: 'meters', coordinateSystem: 'right-handed-y-up', parameters: [], materials: [material],
    parts: [{ id: 'part:surface', name: 'Surface', parentId: null, materialId: material.id, geometry: { kind: 'plane', size: [1, 1] }, transform: { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } }],
  };
}
const validate = new Ajv2020({ strict: false }).compile(schema);

void test('recipe 1.2 persists five per-reference samplers and older source contracts reject them', () => {
  const source = recipe();
  assert(validate(source), JSON.stringify(validate.errors));
  assert.deepEqual(parseModelRecipe(JSON.stringify(source)), source);
  for (const [version, generator] of [['1.0.0', 'forgepilot-static-1'], ['1.1.0', 'forgepilot-static-2']]) {
    const old: Record<string, unknown> = { ...source, schemaVersion: version, generatorVersion: generator };
    assert.equal(validate(old), false);
    assert.throws(() => parseModelRecipe(JSON.stringify(old)));
  }
  const invalidSamplers = [null, {}, { ...samplers[0], minFilter: 9999 }, { ...samplers[0], wrapT: null }, { ...samplers[0], texCoord: 0 }];
  for (const invalid of invalidSamplers) {
    const changed = structuredClone(source) as unknown as { materials: { baseColorTexture: { sampler: unknown } }[] };
    changed.materials[0]!.baseColorTexture.sampler = invalid;
    assert.equal(validate(changed), false);
    assert.throws(() => parseModelRecipe(JSON.stringify(changed)), (error: unknown) => error instanceof ModelDocumentError && error.diagnostic.code === 'MODEL_TEXTURE_SAMPLER_INVALID');
  }
  assert.throws(() => applyModelOperations(JSON.stringify(source), [{ kind: 'model.upgrade', schemaVersion: '1.1.0' }]), (error: unknown) => error instanceof ModelDocumentError && error.diagnostic.code === 'MODEL_VERSION_UNSUPPORTED');
});

void test('GLB export shares one image while retaining different samplers on every texture channel', () => {
  const source = recipe();
  const image = modelPng(2, 255, 2, [128, 128, 255]);
  const output = exportModelGlb(JSON.stringify(source), { images: new Map([['image:shared', { bytes: image, mimeType: 'image/png' }]]), inspectorExecutable: resolve('target/debug/ai-game-player.exe') });
  const gltf = JSON.parse(output.bytes.subarray(20, 20 + output.bytes.readUInt32LE(12)).toString('utf8')) as {
    images: unknown[]; textures: { source: number; sampler: number }[]; samplers: Record<string, number>[];
    materials: { pbrMetallicRoughness: { baseColorTexture: { index: number }; metallicRoughnessTexture: { index: number } }; normalTexture: { index: number }; emissiveTexture: { index: number }; occlusionTexture: { index: number } }[];
  };
  assert.equal(gltf.images.length, 1, 'Image data is independent from sampler bindings');
  assert.equal(gltf.textures.length, 5, 'Shared image with distinct sampling cannot collapse to one GLB texture');
  const material = gltf.materials[0]!;
  const indices = [material.pbrMetallicRoughness.baseColorTexture.index, material.normalTexture.index, material.emissiveTexture.index, material.pbrMetallicRoughness.metallicRoughnessTexture.index, material.occlusionTexture.index];
  indices.forEach((textureIndex, index) => {
    const binding = gltf.textures[textureIndex]!;
    assert.equal(binding.source, 0);
    assert.deepEqual(gltf.samplers[binding.sampler], gltfMaterialSampler(samplers[index]!));
  });
  assert.equal(output.adapterTuple.generator, 'forgepilot-static-3');
  assert.match(output.adapterTuple.adapter, /^forgepilot-static-ts\/3/);
});

void test('legacy recipe exports retain their existing default sampling', () => {
  const source = recipe();
  source.schemaVersion = '1.1.0'; source.generatorVersion = 'forgepilot-static-2';
  for (const channel of channels) delete source.materials[0]![channel]!.sampler;
  const output = exportModelGlb(JSON.stringify(source), { images: new Map([['image:shared', { bytes: modelPng(2, 255, 2), mimeType: 'image/png' }]]), inspectorExecutable: resolve('target/debug/ai-game-player.exe') });
  const gltf = JSON.parse(output.bytes.subarray(20, 20 + output.bytes.readUInt32LE(12)).toString('utf8')) as { textures: unknown[]; samplers: unknown[] };
  assert.deepEqual(gltf.samplers, [gltfMaterialSampler(DEFAULT_RECIPE_SAMPLER)]);
  assert.equal(gltf.textures.length, 1);
});

void test('animated GLB import and editable re-export preserve per-channel sampling', () => {
  const original = exportModelGlb(JSON.stringify(recipe()), { images: new Map([['image:shared', { bytes: modelPng(2, 255, 2, [128, 128, 255]), mimeType: 'image/png' }]]), inspectorExecutable: resolve('target/debug/ai-game-player.exe') });
  const { document, binary } = readGlbContainer(original.bytes);
  assert(binary);
  const values = [0, 1, 0, 0, 0, 0.1, 0, 0];
  const motion = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => motion.writeFloatLE(value, index * 4));
  const views = document.bufferViews as Record<string, unknown>[];
  const accessors = document.accessors as Record<string, unknown>[];
  const input = accessors.length;
  accessors.push({ bufferView: views.length, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] });
  views.push({ buffer: 0, byteOffset: binary.length, byteLength: 8 });
  const output = accessors.length;
  accessors.push({ bufferView: views.length, componentType: 5126, count: 2, type: 'VEC3' });
  views.push({ buffer: 0, byteOffset: binary.length + 8, byteLength: 24 });
  document.animations = [{ name: 'Move', samplers: [{ input, output, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] }];
  document.buffers = [{ byteLength: binary.length + motion.length }];
  const json = Buffer.from(JSON.stringify(document));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20); json.copy(padded);
  const glb = Buffer.alloc(28 + padded.length + binary.length + motion.length);
  glb.writeUInt32LE(0x46546c67); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(glb.length, 8); glb.writeUInt32LE(padded.length, 12); glb.writeUInt32LE(0x4e4f534a, 16); padded.copy(glb, 20);
  const binAt = 20 + padded.length;
  glb.writeUInt32LE(binary.length + motion.length, binAt); glb.writeUInt32LE(0x004e4942, binAt + 4); Buffer.from(binary).copy(glb, binAt + 8); motion.copy(glb, binAt + 8 + binary.length);
  const plan = planAnimationGlb({ bytes: glb, importId: 'import:sampler', animationId: 'animation:sampler', meshResourceId: 'mesh:sampler', ticksPerSecond: 60, missingNormals: 'reject', materialMode: 'standard-pbr', inspectorExecutable: resolve('target/debug/ai-game-player.exe') });
  assert(plan.result);
  const authored = planAnimationModel({ imported: plan.result, modelId: 'model:roundtrip', name: 'Sampler roundtrip' });
  assert.deepEqual(authored.limitations, []); assert(authored.model);
  channels.forEach((channel, index) => assert.deepEqual(authored.model!.materials[0]![channel]!.sampler, samplers[index]));
  const images = new Map(authored.imageResources.map(image => {
    assert(image.asset.mime === 'image/png' || image.asset.mime === 'image/jpeg');
    return [image.asset.id, { bytes: image.content, mimeType: image.asset.mime }] as const;
  }));
  const second = exportModelGlb(JSON.stringify(authored.model), { images, inspectorExecutable: resolve('target/debug/ai-game-player.exe') });
  assert.deepEqual(readGlbContainer(second.bytes).document.samplers, readGlbContainer(original.bytes).document.samplers);
});
