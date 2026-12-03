import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { exportImportedModelGlb } from '../studio/model/model-glb.ts';
import { modelPng } from './fixtures/model-png.ts';
assert(process.argv[2], 'Pass completed AO source/render fixture directory');
const root = resolve(process.argv[2]),
  evidence = mkdtempSync(resolve('artifacts/p43-occlusion-roundtrip-')),
  player = resolve('target/debug/ai-game-player.exe');
const plan = (
  bytes: Buffer,
  materialPolicy: 'strict' | 'base-color-only' = 'strict',
) =>
  planGltfImport({
    importId: 'import:ao-roundtrip',
    sourcePath: 'model.glb',
    files: new Map([['model.glb', bytes]]),
    inspectorExecutable: player,
    materialPolicy,
  });
for (const strength of [0, 1]) {
  const bytes = readFileSync(join(root, `diffuse-128-${strength}.glb`)),
    imported = plan(bytes);
  assert.equal(imported.report.compatibility, 'supported');
  assert(imported.document);
  const material = imported.document.materials[0],
    map = material.occlusionTexture;
  assert(map);
  assert.equal(map.strength, strength);
  const draw = buildImportedGeometry('model:ao-roundtrip', imported.document);
  assert.equal(draw.textures.length, 1);
  assert.equal(
    draw.geometry.materials[0].occlusionTexture?.resourceId,
    draw.textures[0].resourceId,
  );
  const roundtrip = exportImportedModelGlb({
    modelId: 'model:ao-roundtrip',
    name: 'AO roundtrip',
    sourceHash: '0'.repeat(64),
    document: imported.document,
    images: new Map([
      [
        map.imageHash,
        { bytes: modelPng(2, 255, 2, [128, 255, 0]), mimeType: 'image/png' },
      ],
    ]),
    inspectorExecutable: player,
  });
  assert.deepEqual(
    plan(roundtrip.bytes).document?.materials[0].occlusionTexture,
    map,
  );
  const removed = plan(bytes, 'base-color-only');
  assert(
    removed.report.conversions.includes('BASE_COLOR_ONLY:OCCLUSION_TEXTURE'),
  );
  assert.equal(removed.document?.materials[0].occlusionTexture, undefined);
  const noUv = structuredClone(imported.document);
  Reflect.deleteProperty(noUv.meshes[0].geometry, 'uvs');
  assert.throws(() => buildImportedGeometry('model:ao-roundtrip', noUv), /UV0/);
  const invalid = structuredClone(imported.document);
  invalid.materials[0].occlusionTexture!.strength = 2;
  assert.throws(
    () => buildImportedGeometry('model:ao-roundtrip', invalid),
    /strength/,
  );
  writeFileSync(join(evidence, `roundtrip-${strength}.glb`), roundtrip.bytes);
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      strictImport: true,
      roundtrip: true,
      zeroPreserved: true,
      explicitLossReported: true,
      uvAndStrengthGuards: true,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence }));
