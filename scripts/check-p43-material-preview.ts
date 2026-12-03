import assert from 'node:assert/strict';
import { materialPreviewModelSource } from '../studio/model/material-preview-model.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { controlPropFixture } from './fixtures/control-prop.ts';
const recipe = controlPropFixture();
const original = JSON.stringify(recipe);
const material = JSON.stringify({
  schemaVersion: '1.0.0',
  materialId: 'material:preview',
  name: 'Preview',
  baseColor: [0.1, 0.2, 0.3, 1],
  pbr: { metallic: 0, roughness: 0.8 },
});
const projected = materialPreviewModelSource(original, material);
const value = JSON.parse(projected);
assert.deepEqual(value.parts, recipe.parts);
assert.deepEqual(value.parameters, recipe.parameters);
assert.deepEqual(
  value.materials.map((m: { id: string }) => m.id),
  recipe.materials.map((m) => m.id),
);
assert(
  value.materials.every(
    (m: { baseColor: number[]; sourceMaterialId?: string }) =>
      m.baseColor[0] === 0.1 && !m.sourceMaterialId,
  ),
);
assert.deepEqual(
  buildModelGeometry(projected).bounds,
  buildModelGeometry(original).bounds,
);
assert.equal(JSON.stringify(recipe), original);
assert.throws(() => materialPreviewModelSource('{bad', material));
assert.throws(() => materialPreviewModelSource(original, '{}'));
console.log(
  'Material project preview passed: source/parts/parameters/IDs/bounds preserved, material replacement disposable, invalid inputs rejected.',
);
