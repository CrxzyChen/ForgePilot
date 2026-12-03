import assert from 'node:assert/strict';
import { normalizeObjSource } from '../studio/model/model-obj-normalize.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
const encode = (text: string) => new TextEncoder().encode(text);
const normalized = normalizeObjSource(
  'source.obj',
  new Map([
    [
      'source.obj',
      encode(
        'mtllib source.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nusemtl Paint\nf 1//1 2//1 3//1',
      ),
    ],
    ['source.mtl', encode('newmtl Paint\nKd .2 .3 .4')],
  ]),
  { metersPerUnit: 1, upAxis: 'Y', missingNormals: 'reject' },
);
const document = normalized.document;
const materials = document.materials as {
  pbrMetallicRoughness: { metallicFactor: number; roughnessFactor: number };
  emissiveFactor?: number[];
  alphaMode?: string;
}[];
materials[0].pbrMetallicRoughness.metallicFactor = 0.8;
materials[0].pbrMetallicRoughness.roughnessFactor = 0.3;
materials[0].emissiveFactor = [1, 1, 1];
(document.buffers as { uri?: string }[])[0].uri = 'model.bin';
const files = () =>
  new Map([
    ['model.gltf', encode(JSON.stringify(document))],
    ['model.bin', normalized.buffers[0]],
  ]);
const input = {
  importId: 'import:material-conversion',
  sourcePath: 'model.gltf',
  files: files(),
  inspectorExecutable: '',
  // Historical /1 conversion coverage; current standard PBR is lossless.
  standardPbr: false,
};
const strict = planGltfImport(input);
assert.equal(strict.document, null);
assert.equal(strict.report.compatibility, 'blocked');
const converted = planGltfImport({
  ...input,
  materialPolicy: 'base-color-only',
});
assert.ok(converted.document);
assert.equal(converted.report.compatibility, 'converted_with_warnings');
assert.deepEqual(converted.report.limitations, ['METALLIC_ROUGHNESS']);
assert.deepEqual(converted.report.blockingLimitations, []);
assert.ok(!converted.report.conversions.includes('BASE_COLOR_ONLY:EMISSIVE'));
assert.deepEqual(converted.document.materials[0].emissiveFactor, [1, 1, 1]);
assert.equal(converted.report.sourceHash, strict.report.sourceHash);
assert.notEqual(converted.report.settingsHash, strict.report.settingsHash);
assert.deepEqual(
  planGltfImport({ ...input, materialPolicy: 'base-color-only' }),
  converted,
);
materials[0].alphaMode = 'BLEND';
assert.equal(
  planGltfImport({
    ...input,
    files: files(),
    materialPolicy: 'base-color-only',
  }).document,
  null,
);
console.log(
  'Explicit base-color conversion retains source hashes and loss reports, changes settings hash, remains deterministic, and does not authorize transparency loss.',
);
