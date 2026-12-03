import type { Vector3 } from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import {
  createModelTransformPreview,
  inverseModelMatrix,
  modelSelectionRoots,
  type ModelTransformAxis,
  type ModelTransformMode,
} from '../studio/model/model-transform-preview.ts';
import {
  buildModelGeometry,
  modelPartTransforms,
  multiplyModelMatrices,
  transformModelPoint,
} from '../studio/model/model-geometry.ts';
import {
  applyModelOperations,
  createModelOperationPreview,
} from '../studio/model/model-commands.ts';
import { ModelDraft } from '../studio/model/model-draft.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { modelEulerDegreesToQuaternion } from '../studio/model/model-rotation.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import type { ModelPart, ModelRecipe } from '../studio/model/model-types.ts';

const part = (id: string, parentId: string | null): ModelPart => ({
  id,
  name: id,
  parentId,
  materialId: 'material:test',
  geometry: { kind: 'box', size: [1, 0.5, 0.3] },
  transform: {
    translation: [0, 1, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  },
});
const root = part('part:root', null);
root.transform.translation = [1, 0, -1];
root.transform.scale = [2, 1, 0.5];
root.transform.rotation = modelEulerDegreesToQuaternion([10, 45, 0]);
const child = part('part:child', root.id);
child.transform.scale[0] = { parameter: 'parameter:width' };
child.array = { instanceIds: ['part:child-copy'], step: [2, 0, 0] };
const grandchild = part('part:grandchild', child.id);
const other = part('part:other', null);
other.transform.translation = [5, 0, 0];
const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:gizmo',
  name: 'Gizmo fixture',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [{ id: 'parameter:width', value: 2 }],
  materials: [
    { id: 'material:test', name: 'Test', baseColor: [0.4, 0.5, 0.6, 1] },
  ],
  parts: [root, child, grandchild, other],
};
const source = JSON.stringify(recipe);
const previewOperations = createModelOperationPreview(source);
const rename = [{ kind: 'model.rename', name: 'Preview' }];
const firstCandidate = previewOperations(rename);
assert.deepEqual(
  firstCandidate,
  JSON.parse(applyModelOperations(source, rename)),
);
firstCandidate.parts[0].transform.translation[0] = 999;
assert.deepEqual(
  previewOperations(rename),
  JSON.parse(applyModelOperations(source, rename)),
);
assert.throws(() => previewOperations([{ kind: 'model.rename', name: '' }]));
assert.throws(() =>
  previewOperations([
    {
      kind: 'part.update',
      partId: root.id,
      patch: { transform: { ...root.transform, scale: [Infinity, 1, 1] } },
    },
  ]),
);
assert.deepEqual(
  previewOperations(rename),
  JSON.parse(applyModelOperations(source, rename)),
);
const original = buildModelGeometry(source);
let cases = 0;
for (const selected of [root.id, child.id, grandchild.id]) {
  const preview = createModelTransformPreview(source, selected);
  for (const mode of ['move', 'rotate', 'scale'] as ModelTransformMode[])
    for (const axis of ['x', 'y', 'z'] as ModelTransformAxis[]) {
      const amount = mode === 'move' ? 0.7 : mode === 'rotate' ? 37 : 1.5;
      const result = preview(mode, axis, amount);
      const committed = buildModelGeometry(
        applyModelOperations(source, result.operations),
      );
      assert.equal(result.matrices[other.id], undefined);
      for (const mesh of original.meshes) {
        const expected = committed.meshes.find(
          (value) => value.partId === mesh.partId,
        )!;
        for (let vertex = 0; vertex < mesh.positions.length; vertex += 3) {
          const point = mesh.positions.slice(vertex, vertex + 3) as Vector3;
          const actual = result.matrices[mesh.partId]
            ? transformModelPoint(result.matrices[mesh.partId], point)
            : point;
          actual.forEach((value, axis) =>
            assert(
              Math.abs(value - expected.positions[vertex + axis]) < 1e-9,
              `${selected}/${mode}/${axis}/${mesh.partId}`,
            ),
          );
        }
      }
      // Repeated drag positions derive from the start, not cumulative previous updates.
      preview(mode, axis, amount * 2);
      assert.deepEqual(preview(mode, axis, amount), result);
      cases++;
    }
}
const preview = createModelTransformPreview(source, child.id);
const scaled = JSON.parse(
  applyModelOperations(source, preview('scale', 'x', 2).operations),
);
assert.deepEqual(
  scaled.parts.find((p: ModelPart) => p.id === child.id).transform.scale[0],
  { op: 'multiply', left: { parameter: 'parameter:width' }, right: 2 },
);
assert.throws(() => preview('scale', 'x', 0));
assert.throws(() => preview('move', 'x', Infinity));
assert.throws(() => createModelTransformPreview(source, 'part:missing'));
assert.throws(() => inverseModelMatrix(Array(16).fill(0)));
assert.equal(JSON.stringify(recipe), source);
assert.deepEqual(
  modelSelectionRoots(recipe, [root.id, child.id, other.id, child.id]),
  [root.id, other.id],
);
assert.throws(() => createModelTransformPreview(source, []));
for (const selection of [
  [root.id, child.id, other.id],
  [child.id, other.id],
  [other.id, child.id],
]) {
  const groupPreview = createModelTransformPreview(source, selection);
  for (const mode of ['move', 'rotate', 'scale'] as ModelTransformMode[]) {
    for (const axis of ['x', 'y', 'z'] as ModelTransformAxis[]) {
      const result = groupPreview(
        mode,
        axis,
        mode === 'move' ? 0.7 : mode === 'rotate' ? 37 : 1.5,
      );
      assert.equal(result.operations.length, 2);
      const candidate = applyModelOperations(source, result.operations);
      const committed = buildModelGeometry(candidate);
      for (const mesh of original.meshes) {
        const expected = committed.meshes.find(
          (value) => value.partId === mesh.partId,
        )!;
        for (let vertex = 0; vertex < mesh.positions.length; vertex += 3) {
          const point = mesh.positions.slice(vertex, vertex + 3) as Vector3;
          const actual = result.matrices[mesh.partId]
            ? transformModelPoint(result.matrices[mesh.partId], point)
            : point;
          actual.forEach((value, component) =>
            assert(
              Math.abs(value - expected.positions[vertex + component]) < 1e-9,
            ),
          );
        }
      }
      if (mode === 'move') {
        const deltas = [child.id, other.id].map((id) => {
          const beforeMesh = original.meshes.find(
            (mesh) => mesh.partId === id,
          )!;
          const afterMesh = committed.meshes.find(
            (mesh) => mesh.partId === id,
          )!;
          return beforeMesh.positions
            .slice(0, 3)
            .map((v, i) => afterMesh.positions[i] - v);
        });
        deltas[0].forEach((value, i) =>
          assert(
            Math.abs(value - deltas[1][i]) < 1e-9,
            'All selected roots move by the same world vector.',
          ),
        );
      }
      const draft = new ModelDraft(source, modelSourceHash(source));
      draft.apply(result.operations);
      draft.undo();
      assert.equal(draft.source, source);
      cases++;
    }
  }
}
console.log(
  `P36 transform preview: ${cases} parent/child/array move-rotate-scale cases match actual committed mesh vertices; parameters and gesture origin preserved.`,
);
const manyRecipe: ModelRecipe = {
  ...recipe,
  parameters: [],
  parts: Array.from({ length: 250 }, (_, i) => part(`part:batch-${i}`, null)),
};
const manySource = JSON.stringify(manyRecipe);
const manyPreview = createModelTransformPreview(
  manySource,
  manyRecipe.parts.map((p) => p.id),
);
const beforeMany = modelPartTransforms(manyRecipe);
for (const mode of ['move', 'rotate', 'scale'] as const) {
  const result = manyPreview(mode, 'x', mode === 'rotate' ? 25 : 1.5);
  assert.equal(result.operations.length, 250);
  const expected = modelPartTransforms(
    parseModelRecipe(applyModelOperations(manySource, result.operations)),
  );
  for (const [id, before] of beforeMany) {
    const actual = result.matrices[id]
      ? multiplyModelMatrices(result.matrices[id], before)
      : before;
    actual.forEach((value, i) =>
      assert(Math.abs(value - expected.get(id)![i]) < 1e-9),
    );
  }
}
assert.throws(() =>
  createModelOperationPreview(manySource)([
    { kind: 'part.update', partId: 'part:missing', patch: { name: 'Invalid' } },
  ]),
);
assert.equal(JSON.stringify(manyRecipe), manySource);
console.log(
  'PASS 250-part update batches match committed transforms and retain source ownership.',
);
