import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createScalarResolver, parseModelRecipe } from '../studio/model/model-recipe.ts';
import { type ModelRecipe } from '../studio/model/model-types.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

export function tableRecipe(): ModelRecipe {
  return {
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:desk',
    name: 'Desk',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [
      { id: 'parameter:width', value: 2 },
      {
        id: 'parameter:leg-offset',
        value: {
          op: 'divide',
          left: { parameter: 'parameter:width' },
          right: 2,
        },
      },
    ],
    materials: [
      { id: 'material:wood', name: 'Wood', baseColor: [0.4, 0.2, 0.1, 1] },
    ],
    parts: [
      {
        id: 'part:top',
        name: 'Top',
        parentId: null,
        materialId: 'material:wood',
        geometry: {
          kind: 'box',
          size: [{ parameter: 'parameter:width' }, 0.1, 1],
        },
        transform: {
          translation: [0, 1, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
      {
        id: 'part:drawer',
        name: 'Drawer',
        parentId: null,
        materialId: 'material:wood',
        geometry: { kind: 'box', size: [0.4, 0.2, 0.5] },
        transform: {
          translation: [0, 0.8, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  };
}
let negativeCases = 0;
function rejects(code: string, edit: (recipe: ModelRecipe) => void) {
  const recipe = tableRecipe();
  edit(recipe);
  assert.throws(
    () => parseModelRecipe(JSON.stringify(recipe)),
    (e: unknown) =>
      e instanceof ModelDocumentError &&
      e.diagnostic.code === code &&
      typeof e.diagnostic.path === 'string',
  );
  negativeCases++;
}
const initial = tableRecipe();
const source = JSON.stringify(initial);
const parsed = parseModelRecipe(source);
assert.deepEqual(parsed, initial);
parsed.parameters[0].value = 3;
const updated = parseModelRecipe(JSON.stringify(parsed));
const resolve = createScalarResolver(updated);
assert.equal(resolve({ parameter: 'parameter:leg-offset' }, '/test'), 1.5);
assert.deepEqual(updated.parts[1], initial.parts[1]);
assert.equal(
  source,
  JSON.stringify(initial),
  'parsing/editing must not mutate source',
);
rejects('MODEL_VERSION_UNSUPPORTED', (r) => {
  r.schemaVersion = '99' as never;
});
rejects('MODEL_COORDINATES', (r) => {
  r.units = 'centimeters' as never;
});
rejects('MODEL_GENERATOR_UNSUPPORTED', (r) => {
  r.generatorVersion = 'future' as never;
});
rejects('MODEL_DUPLICATE_ID', (r) => {
  r.parts[1].id = r.parts[0].id;
});
rejects('MODEL_PARENT_CYCLE', (r) => {
  r.parts[0].parentId = r.parts[1].id;
  r.parts[1].parentId = r.parts[0].id;
});
rejects('MODEL_PARENT_MISSING', (r) => {
  r.parts[0].parentId = 'part:missing';
});
rejects('MODEL_MATERIAL_MISSING', (r) => {
  r.parts[0].materialId = 'material:missing';
});
rejects('MODEL_QUATERNION', (r) => {
  r.parts[0].transform.rotation = [0, 0, 0, 0];
});
rejects('MODEL_POSITIVE', (r) => {
  r.parts[0].transform.scale[0] = -1;
});
rejects('MODEL_POSITIVE', (r) => {
  r.parameters[0].value = 0;
});
rejects('MODEL_PARAMETER_CYCLE', (r) => {
  r.parameters[0].value = { parameter: 'parameter:leg-offset' };
});
rejects('MODEL_PARAMETER_MISSING', (r) => {
  r.parameters[0].value = { parameter: 'parameter:missing' };
});
rejects('MODEL_DIVISION_ZERO', (r) => {
  r.parameters[0].value = { op: 'divide', left: 1, right: 0 };
});
rejects('MODEL_NUMBER', (r) => {
  r.parameters[0].value = { op: 'multiply', left: 1000000, right: 1000000 };
});
rejects('MODEL_UNKNOWN_FIELD', (r) => {
  Object.assign(r.parts[0], { rendererHandle: 0 });
});
rejects('MODEL_EXPRESSION_BUDGET', (r) => {
  for (let i = 0; i < 18; i++)
    r.parameters[0].value = {
      op: 'add',
      left: r.parameters[0].value,
      right: 1,
    };
});
rejects('MODEL_DUPLICATE_ID', (r) => {
  r.parts[0].array = { instanceIds: ['part:drawer'], step: [1, 0, 0] };
});
rejects('MODEL_BUDGET', (r) => {
  r.parts[0].array = {
    instanceIds: Array.from({ length: 250 }, (_, i) => `part:copy-${i}`),
    step: [1, 0, 0],
  };
});
assert.throws(() => parseModelRecipe('{'), ModelDocumentError);
assert.throws(
  () => parseModelRecipe(' '.repeat(2_000_001)),
  ModelDocumentError,
);
const schema = JSON.parse(
  readFileSync(
    new URL('../schemas/model-recipe.schema.json', import.meta.url),
    'utf8',
  ),
);
assert.deepEqual(schema.properties.schemaVersion.enum, [
  initial.schemaVersion,
  '1.1.0',
]);
assert.equal(schema.properties.parts.maxItems, 250);
console.log(
  JSON.stringify({
    gate: 'P35 model document foundation',
    negativeCases,
    parameterDependency: true,
    independentDrawer: true,
    geometryBuildValidated: false,
    result: 'passed',
  }),
);
