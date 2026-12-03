import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssetCandidateModelPreview } from '../contracts/asset-candidate-preview.ts';
import { assertAssetCandidateAnimationBudget } from './asset-candidate-preview-budget.ts';

function fixture(): AssetCandidateModelPreview['model'] {
  const reference = { resourceId: 'image:preview' };
  return {
    draw: {
      geometry: {
        modelId: 'model:preview', generatorVersion: 'budget-fixture/1', triangleCount: 1,
        bounds: { min: [0, 0, 0], max: [1, 1, 0] },
        materials: [{ id: 'material:preview', name: 'Preview', baseColor: [1, 1, 1, 1],
          baseColorTexture: reference, emissiveTexture: reference, normalTexture: reference,
          metallicRoughnessTexture: reference, occlusionTexture: reference }],
        meshes: [{ partId: 'part:preview', sourcePartId: 'part:preview', materialId: 'material:preview',
          positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
          indices: [0, 1, 2], uvs: [0, 0, 1, 0, 0, 1], bounds: { min: [0, 0, 0], max: [1, 1, 0] } }],
      },
      materialSettings: [], mirroredParts: [],
      textures: [{ resourceId: reference.resourceId, imageHash: 'a'.repeat(64), texCoord: 0,
        sampler: { wrapS: 10497, wrapT: 10497, minFilter: 9987, magFilter: 9729 } }],
    },
    images: [{ sha256: 'a'.repeat(64), mimeType: 'image/png', width: 2, height: 2, decodedBytes: 16,
      bytes: new Uint8Array(1), hasTransparency: false }],
    animation: {
      meshResourceId: 'model:preview', bounds: { min: [0, 0, 0], max: [1, 1, 0] }, clips: [],
      source: { format: 'prepared-animation-playback/1', sourceSchemaVersion: '1.3.0', sourceSha256: 'a'.repeat(64), animationId: 'animation:preview', ticksPerSecond: 60,
        nodes: [], skeletons: [], skins: [], clips: [] },
      parts: [{ partId: 'part:preview', sourcePartId: 'part:preview', kind: 'skin', bindingId: 'skin:preview',
        boneIds: ['bone:preview'], vertexBytes: new Uint8Array(3 * 128), vertexCount: 3 }],
    },
  };
}

void test('candidate animation accounting includes immutable draw, skin, palette, role sharing and full mip chain', () => {
  const model = fixture();
  // One image is shared by five references, uploaded once per color space.
  // 2x2 plus 1x1 mip costs 20 bytes per role, not five separate textures.
  assert.equal(assertAssetCandidateAnimationBudget(model), 4 + 3 * (44 + 16 + 128 + 64) + 64 + 2 * (16 + 4));
  model.draw.textures[0].sampler.minFilter = 9729;
  assert.equal(assertAssetCandidateAnimationBudget(model), 4 + 3 * (44 + 16 + 128 + 64) + 64 + 2 * 16);
});

void test('combined animation residency rejects before allocation although draw, skin and textures each fit individually', () => {
  const model = fixture(), corners = 180_000;
  model.draw.geometry.meshes[0].indices = Array(corners).fill(0);
  model.animation!.parts[0].vertexBytes = new Uint8Array(corners * 128);
  model.animation!.parts[0].vertexCount = corners;
  model.images[0].width = 4096;
  model.images[0].height = 2048;
  model.images[0].decodedBytes = 4096 * 2048 * 4;
  assert(corners * (44 + 16 + 128 + 64) < 128 * 1024 * 1024);
  assert(2 * 4096 * 2048 * 4 * 4 / 3 < 128 * 1024 * 1024);
  assert.throws(() => assertAssetCandidateAnimationBudget(model), /128 MiB GPU/);
  // This new candidate-animation gate does not replace the existing static preview budget.
  delete model.animation;
  assert.equal(assertAssetCandidateAnimationBudget(model), 0);
});
