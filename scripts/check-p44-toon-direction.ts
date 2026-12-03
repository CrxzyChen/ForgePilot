import assert from 'node:assert/strict';
import { validateMaterialToon } from '../studio/model/material-toon.ts';
import { parseMaterialSource } from '../studio/model/material-source.ts';
import { inspectStaticGltfMaterial } from '../studio/model/model-gltf-material.ts';
const base = { threshold: 0.5, softness: 0.1, shadowColor: [0.2, 0.1, 0.3] };
for (const lightDirection of [
  [1, 0, 0],
  [-0.4, 0.2, 1],
  [0, 0, -1],
]) {
  const toon = { ...base, lightDirection };
  validateMaterialToon(toon);
  assert.deepEqual(
    parseMaterialSource(
      JSON.stringify({
        schemaVersion: '1.0.0',
        materialId: 'material:direction',
        name: 'Direction',
        baseColor: [1, 1, 1, 1],
        toon,
      }),
    ).toon,
    toon,
  );
  assert.deepEqual(
    inspectStaticGltfMaterial(
      { materials: [{ extras: { forgepilotToon: { version: 1, ...toon } } }] },
      0,
    ).toon,
    toon,
  );
}
for (const lightDirection of [
  null,
  [],
  [1, 0],
  [0, 0, 0],
  [1e-12, 0, 0],
  [2, 0, 0],
  [NaN, 0, 1],
  [0, Infinity, 1],
  ['1', 0, 0],
  [0, 0, 1, 1],
])
  assert.throws(() => validateMaterialToon({ ...base, lightDirection }));
validateMaterialToon(base);
console.log(
  'P44 Toon local light direction: validation, legacy omission, shared material and GLB import passed.',
);
