import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { exportModelGlb, exportImportedModelGlb } from '../studio/model/model-glb.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { applyImportOverrides } from '../studio/model/model-import-overrides.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { modelPng } from './fixtures/model-png.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-pbr-roundtrip-'));
const source = JSON.parse(
  readFileSync(
    resolve('artifacts/p44-pbr-native-4YGcKq/metal-polished.model.json'),
    'utf8',
  ),
);
const image = modelPng(4, 255, 4, [17, 128, 64]),
  hash = createHash('sha256').update(image).digest('hex');
source.materials[0].metallicRoughnessTexture = {
  resourceId: 'image:metal-rough',
};
const player = resolve('target/debug/ai-game-player.exe');
const exported = exportModelGlb(JSON.stringify(source), {
  images: new Map([
    ['image:metal-rough', { bytes: image, mimeType: 'image/png' as const }],
  ]),
  inspectorExecutable: player,
});
const plan = (
  bytes: Buffer,
  materialPolicy: 'strict' | 'base-color-only' = 'strict',
) =>
  planGltfImport({
    importId: 'import:pbr-roundtrip',
    sourcePath: 'model.glb',
    files: new Map([['model.glb', bytes]]),
    inspectorExecutable: player,
    materialPolicy,
  });
const imported = plan(exported.bytes);
assert.equal(imported.report.compatibility, 'supported');
assert(imported.document);
const material = imported.document.materials[0];
assert.equal(material.metallicRoughnessTexture?.imageHash, hash);
const draw = buildImportedGeometry('model:roundtrip', imported.document);
assert.equal(draw.textures.length, 1);
assert.equal(
  draw.geometry.materials[0].metallicRoughnessTexture?.resourceId,
  draw.textures[0].resourceId,
);
const roundtrip = exportImportedModelGlb({
  modelId: 'model:roundtrip',
  name: 'Roundtrip',
  sourceHash: '0'.repeat(64),
  document: imported.document,
  images: new Map([[hash, { bytes: image, mimeType: 'image/png' }]]),
  inspectorExecutable: player,
});
assert.deepEqual(
  plan(roundtrip.bytes).document?.materials[0].metallicRoughnessTexture,
  material.metallicRoughnessTexture,
);
const stripped = plan(exported.bytes, 'base-color-only');
assert(
  stripped.report.conversions.includes('BASE_COLOR_ONLY:METALLIC_ROUGHNESS'),
);
assert.equal(
  stripped.document?.materials[0].metallicRoughnessTexture,
  undefined,
);
const removed = applyImportOverrides(imported.document, [
  { kind: 'material.pbr', id: material.id, value: null },
]);
assert.equal(removed.materials[0].metallicRoughnessTexture, undefined);
assert(material.metallicRoughnessTexture);
const op = {
  kind: 'material.texture',
  id: material.id,
  channel: 'metallicRoughnessTexture',
  value: { resourceId: 'image:replacement', sha256: hash },
};
const bindings = new Map([['image:replacement', new Set([hash])]]);
assert.throws(() => applyImportOverrides(removed, [op], bindings), /PBR mode/);
assert.throws(
  () => applyImportOverrides(imported.document, [op]),
  /verified owned snapshot/,
);
assert.equal(
  applyImportOverrides(imported.document, [op], bindings).materials[0]
    .metallicRoughnessTexture?.imageHash,
  hash,
);
const noUv = structuredClone(imported.document);
Reflect.deleteProperty(noUv.meshes[0].geometry, 'uvs');
assert.throws(() => buildImportedGeometry('model:roundtrip', noUv), /UV0/);
const noPbr = structuredClone(source);
delete noPbr.materials[0].pbr;
assert.throws(() => parseModelRecipe(JSON.stringify(noPbr)));
writeFileSync(join(evidence, 'model.glb'), roundtrip.bytes);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      sourceExport: true,
      strictImport: true,
      derivedTextureBinding: true,
      roundtrip: true,
      explicitLossReported: true,
      immutableOverrides: true,
      hashAndUvGuards: true,
      visualAcceptance: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence }));
