import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryModelContextReferences } from '../studio/model/model-context-references.ts';

const root = mkdtempSync(join(tmpdir(), 'p38-context-references-'));
for (const dir of ['models', 'assets', 'scenes', 'prefabs'])
  mkdirSync(join(root, dir));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
const hash = (path: string) =>
  createHash('sha256')
    .update(readFileSync(join(root, path)))
    .digest('hex');
put('project.aigame.json', { paths: { scenes: 'scenes' } });
const path = 'models/prop.model.json';
const modelId = 'model:prop';
put(path, {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId,
  name: 'Prop',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  parts: [],
  materials: [{ id: 'material:base', name: 'Base', baseColor: [1, 1, 1, 1] }],
});
const manifestPath = 'assets/asset-manifest.json';
const assets = ['asset:first', 'asset:second'].map((id) => ({
  id,
  kind: 'mesh',
  source: { type: 'model-recipe', path, modelId },
}));
put(manifestPath, { schemaVersion: '1.0.0', assets });
const scene = {
  schemaVersion: '2.0.0-alpha.1',
  id: 'scene:context',
  objects: assets.map((asset, i) => ({
    id: `object:${i}`,
    components: [
      { id: `component:${i}`, type: 'render:mesh3d', data: { mesh: asset.id } },
    ],
  })),
};
put('scenes/main.json', scene);
put('prefabs/prop.json', { ...scene, id: 'prefab:context' });
const input = { path, expectedSourceHash: hash(path) };
const sourceBefore = readFileSync(join(root, path));
const manifestBefore = readFileSync(join(root, manifestPath));
const result = queryModelContextReferences(root, input);
assert.equal(result.complete, true);
assert.deepEqual(result.resourceIds, ['asset:first', 'asset:second']);
assert.equal(result.references.length, 4);
assert.equal(result.documents.length, 2);
assert.equal(result.modelId, modelId);
assert.deepEqual(queryModelContextReferences(root, input), result);
assert.deepEqual(readFileSync(join(root, path)), sourceBefore);
assert.deepEqual(readFileSync(join(root, manifestPath)), manifestBefore);
assert.throws(
  () =>
    queryModelContextReferences(root, {
      ...input,
      expectedSourceHash: '0'.repeat(64),
    }),
  /changed before/,
);
assert.throws(() =>
  queryModelContextReferences(root, {
    ...input,
    path: 'models/../../outside.model.json',
  }),
);
put('scenes/broken.json', { invalid: true });
assert.equal(queryModelContextReferences(root, input).complete, false);
put(manifestPath, { schemaVersion: '1.0.0', assets: [...assets, assets[0]] });
assert.throws(() => queryModelContextReferences(root, input), /duplicate/);
put(manifestPath, {
  schemaVersion: '1.0.0',
  assets: [
    { ...assets[0], source: { ...assets[0].source, modelId: 'model:wrong' } },
  ],
});
assert.throws(() => queryModelContextReferences(root, input), /inconsistent/);
writeFileSync(join(root, manifestPath), '{broken');
assert.throws(() => queryModelContextReferences(root, input), /Malformed/);
const importId = 'import:context';
const importBase = `models/imports/${createHash('sha256').update(importId).digest('hex')}`;
mkdirSync(join(root, importBase), { recursive: true });
const importPath = `${importBase}/model.import.json`;
put(importPath, {
  schemaVersion: '1.0.0',
  kind: 'imported-mesh',
  importId,
  modelId,
});
put(manifestPath, {
  schemaVersion: '1.0.0',
  assets: [
    {
      ...assets[0],
      source: { type: 'imported-mesh', path: importPath, modelId },
    },
  ],
});
const imported = queryModelContextReferences(root, {
  path: importPath,
  expectedSourceHash: hash(importPath),
});
assert.deepEqual(imported.resourceIds, ['asset:first']);
assert.equal(imported.references.length, 2);
assert.equal(
  imported.complete,
  false,
  'Malformed scene must remain visible for imported models too.',
);
const outside = mkdtempSync(join(tmpdir(), 'p38-context-outside-'));
writeFileSync(join(outside, 'escaped.model.json'), sourceBefore);
symlinkSync(
  outside,
  join(root, 'models/linked'),
  process.platform === 'win32' ? 'junction' : 'dir',
);
assert.throws(
  () =>
    queryModelContextReferences(root, {
      path: 'models/linked/escaped.model.json',
      expectedSourceHash: createHash('sha256')
        .update(sourceBefore)
        .digest('hex'),
    }),
  (error: unknown) =>
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === 'MODEL_TRANSACTION_PATH_UNSAFE',
);
console.log(
  JSON.stringify({
    gate: 'P38 saved model reference context',
    result: 'passed',
    root,
    publishedGeometryValidated: false,
  }),
);
