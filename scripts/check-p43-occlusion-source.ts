import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import materialSchema from '../schemas/material-source.schema.json' with { type: 'json' };
import { parseMaterialSource, resolveMaterialSources } from '../studio/model/material-source.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { materialTextureIds } from '../studio/model/material-textures.ts';
const validate = new Ajv2020({ strict: false }).compile(schema),
  validateMaterial = new Ajv2020({ strict: false }).compile(materialSchema);
const recipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:ao',
  name: 'AO',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  parts: [],
  materials: [
    {
      id: 'material:slot',
      name: 'Slot',
      baseColor: [1, 1, 1, 1],
      occlusionTexture: { resourceId: 'image:ao', strength: 0 },
    },
  ],
};
assert(validate(recipe));
const parsed = parseModelRecipe(JSON.stringify(recipe));
assert.equal(parsed.materials[0].occlusionTexture?.strength, 0);
assert.deepEqual(materialTextureIds(parsed.materials[0]), ['image:ao']);
const material = {
  schemaVersion: '1.0.0',
  materialId: 'material:shared',
  name: 'Shared',
  baseColor: [1, 1, 1, 1],
  occlusionTexture: { resourceId: 'image:shared-ao', strength: 0.5 },
};
assert(validateMaterial(material));
assert.equal(
  parseMaterialSource(JSON.stringify(material)).occlusionTexture?.strength,
  0.5,
);
parsed.materials[0].sourceMaterialId = material.materialId;
const resolved = resolveMaterialSources(
  parsed,
  new Map([[material.materialId, JSON.stringify(material)]]),
);
assert.deepEqual(
  resolved.materials[0].occlusionTexture,
  material.occlusionTexture,
);
assert.equal(
  parsed.materials[0].occlusionTexture?.strength,
  0,
  'Resolving shared sources mutated authoring input',
);
const without = { ...material, occlusionTexture: undefined };
assert.equal(
  resolveMaterialSources(
    parsed,
    new Map([[material.materialId, JSON.stringify(without)]]),
  ).materials[0].occlusionTexture,
  undefined,
  'Removed shared channel left embedded fallback',
);
for (const value of [null, -1, 1.1, '0']) {
  const invalid = structuredClone(recipe);
  Object.assign(invalid.materials[0].occlusionTexture, { strength: value });
  assert(!validate(invalid));
  assert.throws(() => parseModelRecipe(JSON.stringify(invalid)));
  const invalidMaterial = {
    ...material,
    occlusionTexture: { resourceId: 'image:ao', strength: value },
  };
  assert(!validateMaterial(invalidMaterial));
  assert.throws(() => parseMaterialSource(JSON.stringify(invalidMaterial)));
}
const old = {
  ...recipe,
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
};
assert(!validate(old));
assert.throws(() => parseModelRecipe(JSON.stringify(old)));
console.log(
  'AO source/schema: bounded channel, shared override/removal, dependency enumeration and legacy rejection passed.',
);
