import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelAuthoringService } from '../studio/model/model-authoring-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';

const root = mkdtempSync(join(tmpdir(), 'p38-model-diff-'));
mkdirSync(join(root, 'models'));
const path = 'models/prop.model.json';
const source = JSON.stringify({
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:diff',
  name: 'Diff',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [{ id: 'parameter:width', value: 2 }],
  materials: [
    { id: 'material:base', name: 'Base', baseColor: [1, 1, 1, 1] },
    { id: 'material:unused', name: 'Unused', baseColor: [0, 1, 0, 1] },
  ],
  parts: [
    {
      id: 'part:body',
      name: 'Body',
      parentId: null,
      materialId: 'material:base',
      geometry: { kind: 'box', size: [{ parameter: 'parameter:width' }, 1, 1] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
writeFileSync(join(root, path), source);
const service = new ModelAuthoringService(root);
const preview = (operations: unknown[]) => {
  const result = service.mutate('model.edit', {
    path,
    expectedSourceHash: modelSourceHash(source),
    operations,
  });
  assert.equal(readFileSync(join(root, path), 'utf8'), source);
  return result.data as {
    changedPartIds: string[];
    affectedPartIds: string[];
    changedMaterialIds: string[];
  };
};
const removed = preview([
  { kind: 'material.remove', materialId: 'material:unused' },
]);
assert.deepEqual(removed.changedMaterialIds, ['material:unused']);
assert.deepEqual(removed.changedPartIds, []);
assert.deepEqual(removed.affectedPartIds, []);
const parameter = preview([
  { kind: 'parameter.set', parameterId: 'parameter:width', value: 4 },
]);
assert.deepEqual(parameter.changedPartIds, []);
assert.deepEqual(parameter.affectedPartIds, ['part:body']);
const material = preview([
  {
    kind: 'material.set',
    material: { id: 'material:base', name: 'Base', baseColor: [1, 0, 0, 1] },
  },
]);
assert.deepEqual(material.changedMaterialIds, ['material:base']);
assert.deepEqual(material.affectedPartIds, ['part:body']);
const part = preview([{ kind: 'part.remove', partId: 'part:body' }]);
assert.deepEqual(part.changedPartIds, ['part:body']);
assert.deepEqual(part.affectedPartIds, ['part:body']);
assert.throws(() =>
  preview([{ kind: 'material.remove', materialId: 'material:base' }]),
);
assert.throws(() => preview([{ kind: 'sculpt', partId: 'part:body' }]));
console.log(
  JSON.stringify({ gate: 'P38 semantic model diff', result: 'passed', root }),
);
