import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import materialSchema from '../schemas/material-source.schema.json' with { type: 'json' };
import { parseMaterialSource, resolveMaterialSources } from '../studio/model/material-source.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
const validate = new Ajv2020({ strict: false }).compile(schema),
  validateMaterial = new Ajv2020({ strict: false }).compile(materialSchema);
const recipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:blend',
  name: 'Blend',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  parts: [],
  materials: [
    {
      id: 'material:slot',
      name: 'Slot',
      baseColor: [1, 1, 1, 0.25],
      alphaMode: 'BLEND',
    },
  ],
};
const shared = {
  schemaVersion: '1.0.0',
  materialId: 'material:shared',
  name: 'Shared',
  baseColor: [1, 1, 1, 0],
  alphaMode: 'BLEND',
};
assert(validate(recipe));
assert(validateMaterial(shared));
const parsed = parseModelRecipe(JSON.stringify(recipe));
assert.equal(parseMaterialSource(JSON.stringify(shared)).baseColor[3], 0);
parsed.materials[0].sourceMaterialId = shared.materialId;
const resolved = resolveMaterialSources(
  parsed,
  new Map([[shared.materialId, JSON.stringify(shared)]]),
);
assert.equal(resolved.materials[0].alphaMode, 'BLEND');
assert.equal(resolved.materials[0].baseColor[3], 0);
assert.equal(parsed.materials[0].baseColor[3], 0.25);
for (const change of [
  { alphaCutoff: 0 },
  { alphaMode: 'OTHER' },
  { outline: { width: 0.01, color: [0, 0, 0] } },
]) {
  const r = { ...recipe, materials: [{ ...recipe.materials[0], ...change }] },
    m = { ...shared, ...change };
  assert(!validate(r));
  assert.throws(() => parseModelRecipe(JSON.stringify(r)));
  assert(!validateMaterial(m));
  assert.throws(() => parseMaterialSource(JSON.stringify(m)));
}
const old = {
  ...recipe,
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
};
assert(!validate(old));
assert.throws(() => parseModelRecipe(JSON.stringify(old)));
console.log(
  'BLEND source/schema/shared resolution: zero preserved, invalid cutoff/mode/outline and legacy version rejected.',
);
