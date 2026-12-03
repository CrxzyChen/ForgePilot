import assert from 'node:assert/strict';
import { describeModelReferences, parameterRemovalOperations, materialRemovalOperations } from '../studio/model/model-reference-operations.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { ModelDraft } from '../studio/model/model-draft.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';

const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:references',
  name: 'References',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [
    { id: 'parameter:width', value: 2 },
    { id: 'parameter:other', value: 3 },
    {
      id: 'parameter:derived',
      value: {
        op: 'add',
        left: { parameter: 'parameter:width' },
        right: { parameter: 'parameter:other' },
      },
    },
  ],
  materials: [
    { id: 'material:wood', name: 'Wood', baseColor: [1, 0, 0, 1] },
    { id: 'material:metal', name: 'Metal', baseColor: [0, 0, 1, 1] },
  ],
  parts: [
    {
      id: 'part:top',
      name: 'Top',
      parentId: null,
      materialId: 'material:wood',
      geometry: {
        kind: 'box',
        size: [
          { parameter: 'parameter:derived' },
          { parameter: 'parameter:width' },
          1,
        ],
      },
      transform: {
        translation: [{ parameter: 'parameter:width' }, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      array: {
        instanceIds: ['part:copy'],
        step: [{ parameter: 'parameter:width' }, 0, 0],
      },
    },
  ],
};
const source = JSON.stringify(recipe);
const refs = describeModelReferences(recipe);
assert.equal(
  refs.parameters.get('parameter:width')?.length,
  2,
  'Deduplicate repeated references from one part.',
);
assert.deepEqual(
  refs.materials.get('material:wood')?.map((owner) => owner.id),
  ['part:top'],
);
assert.throws(
  () => parameterRemovalOperations(source, 'parameter:width', false),
  /参数仍被引用/u,
);
const operations = parameterRemovalOperations(source, 'parameter:width', true);
const changed = applyModelOperations(source, operations);
const parsed = JSON.parse(changed) as ModelRecipe;
assert.equal(
  parsed.parameters.some((item) => item.id === 'parameter:width'),
  false,
);
assert.deepEqual(
  parsed.parameters.find((item) => item.id === 'parameter:derived')?.value,
  { op: 'add', left: 2, right: { parameter: 'parameter:other' } },
);
assert.deepEqual(
  buildModelGeometry(changed),
  buildModelGeometry(source),
  'Removing with preserved values must not change geometry.',
);
const draft = new ModelDraft(source, modelSourceHash(source));
draft.apply(operations);
assert.equal(draft.source, changed);
draft.undo();
assert.equal(
  draft.source,
  source,
  'One exact undo restores all references and definition.',
);
assert.throws(
  () => materialRemovalOperations(source, 'material:wood'),
  /请选择替代材质|选择替代材质/u,
);
assert.throws(() =>
  materialRemovalOperations(source, 'material:wood', 'material:wood'),
);
assert.throws(() =>
  materialRemovalOperations(source, 'material:wood', 'material:missing'),
);
const replaced = applyModelOperations(
  source,
  materialRemovalOperations(source, 'material:wood', 'material:metal'),
);
assert.equal(JSON.parse(replaced).parts[0].materialId, 'material:metal');
assert.equal(JSON.parse(replaced).materials.length, 1);
assert.throws(
  () => materialRemovalOperations(replaced, 'material:metal'),
  /至少保留/u,
);
assert.equal(
  JSON.stringify(recipe),
  source,
  'Planning must not mutate the original.',
);
assert.throws(() =>
  parameterRemovalOperations(source, 'parameter:missing', true),
);
const unused = structuredClone(recipe);
unused.parameters.push({ id: 'parameter:unused', value: 1 });
assert.equal(
  parameterRemovalOperations(JSON.stringify(unused), 'parameter:unused', false)
    .length,
  1,
);
assert.equal(materialRemovalOperations(source, 'material:metal').length, 1);
const overBudget = structuredClone(recipe);
overBudget.parts = Array.from({ length: 250 }, (_, index) => {
  const part = structuredClone(recipe.parts[0]);
  part.id = `part:budget-${index}`;
  delete part.array;
  return part;
});
for (let index = 0; index < 6; index++)
  overBudget.parameters.push({
    id: `parameter:dependent-${index}`,
    value: { parameter: 'parameter:width' },
  });
assert.throws(
  () =>
    parameterRemovalOperations(
      JSON.stringify(overBudget),
      'parameter:width',
      true,
    ),
  /1–256/u,
  'Oversized deletion must fail as one batch, not partially apply.',
);
console.log(
  JSON.stringify({
    gate: 'P36 model reference removal',
    explicitConsequences: true,
    geometryPreserved: true,
    unrelatedReferencesPreserved: true,
    oneUndoExact: true,
    materialReplacementRequired: true,
    sourceUnchanged: true,
    oversizedBatchRejected: true,
    result: 'passed',
  }),
);
