import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defaultSweep } from '../studio/model/model-sweep.ts';
import { defaultLoft } from '../studio/model/model-loft.ts';
import { queryControlSelection } from '../studio/model/control-mesh-query.ts';
import { controlPropFixture } from './fixtures/control-prop.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const evidence = mkdtempSync(resolve('artifacts/p42-curve-query-'));
mkdirSync(join(evidence, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'curves',
  name: 'Curve query verification',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const recipe = controlPropFixture();
const sweep = defaultSweep();
recipe.parts[0].geometry = sweep;
const partId = recipe.parts[0].id;
const query = (kind: string, id: string) =>
  queryControlSelection(recipe, { partId, kind, id });
const original = structuredClone(recipe);
const first = query('path-node', sweep.path[0].id);
assert.deepEqual(first.neighbors, {
  previous: null,
  next: sweep.path[1].id,
  closed: false,
});
assert.deepEqual(query('path-node', sweep.path.at(-1)!.id).neighbors, {
  previous: sweep.path.at(-2)!.id,
  next: null,
  closed: false,
});
assert.deepEqual(query('profile-point', sweep.profile[0].id).neighbors, {
  previous: sweep.profile.at(-1)!.id,
  next: sweep.profile[1].id,
  closed: true,
});
assert.equal(
  query('profile-point', sweep.profile[0].id).coordinateSpace,
  'profile-local-uv-plane',
);
if ('position' in first.element) first.element.position[0] = 99;
first.selection.id = 'node:changed';
assert.deepEqual(
  recipe,
  original,
  'Query result must not alias any source data',
);
for (const selection of [
  { partId, kind: 'path-node', id: 'node:missing' },
  { partId, kind: 'path-node', id: sweep.profile[0].id },
  { partId, kind: 'vertex', id: sweep.path[0].id },
  { partId, kind: 'loft-section', id: sweep.path[0].id },
  { partId, kind: 'edge', id: 'path-link:0' },
  { partId, kind: 'path-node', id: sweep.path[0].id, index: 0 },
  { partId: 'part:missing', kind: 'path-node', id: sweep.path[0].id },
])
  assert.throws(() => queryControlSelection(recipe, selection), {
    diagnostic: {
      code: 'MODEL_SELECTION_INVALID',
      path: '/selection',
      message:
        'Expected an existing source partId, supported selection kind and stable element id.',
    },
  });

for (const geometry of [sweep, defaultLoft()]) {
  recipe.parts[0].geometry = geometry;
  const path = `models/${geometry.kind}.model.json`;
  registry.execute('model.create', { path, recipe, expectedSourceHash: null });
  const before = readFileSync(join(project.root, path), 'utf8');
  const selection =
    geometry.kind === 'sweep'
      ? { partId, kind: 'path-node', id: geometry.path[1].id }
      : { partId, kind: 'loft-section', id: geometry.sections[1].id };
  const result = registry.execute('model.query', { path, selection }).data as {
    sourceHash: string;
    source?: string;
    element: unknown;
  };
  assert.equal(result.sourceHash, modelSourceHash(before));
  assert.equal(result.source, undefined);
  assert.deepEqual(
    result.element,
    geometry.kind === 'sweep' ? geometry.path[1] : geometry.sections[1],
  );
  if (process.argv.includes('--mcp')) {
    for (const bundled of process.argv.includes('--bundled')
      ? [false, true]
      : [false]) {
      assert.deepEqual(
        callImportMcp(
          project.root,
          'model.query',
          { path, selection },
          { bundled },
        ),
        JSON.parse(JSON.stringify(result)),
      );
      const discovery = callImportMcp<{ geometry: string[] }>(
        project.root,
        'model.describe',
        {},
        { bundled },
      );
      assert(discovery.geometry.includes('sweep'));
      callImportMcp(
        project.root,
        'model.query',
        { path, selection: { ...selection, id: 'node:missing' } },
        { bundled, expectError: true },
      );
    }
  }
  assert.equal(
    readFileSync(join(project.root, path), 'utf8'),
    before,
    'Query/describe including failures must leave source bytes unchanged',
  );
}
assert.deepEqual(query('loft-section', 'section:root').neighbors, {
  previous: null,
  next: 'section:middle',
  closed: false,
});
assert.deepEqual(query('loft-section', 'section:tip').neighbors, {
  previous: 'section:middle',
  next: null,
  closed: false,
});
console.log(
  JSON.stringify({
    result: 'passed',
    evidence,
    sourceIdentity: true,
    readOnly: true,
    discovery: true,
    mcp: process.argv.includes('--mcp'),
    bundled: process.argv.includes('--bundled'),
    realCopilot: false,
  }),
);
