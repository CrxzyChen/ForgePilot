import assert from 'node:assert/strict';
import { defaultSweep } from '../studio/model/model-sweep.ts';
import { sweepPathControls, sweepPathMove } from '../studio/electron/renderer/sweep-path-controls.ts';
import { controlPropFixture } from './fixtures/control-prop.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';

const geometry = defaultSweep(),
  before = structuredClone(geometry);
const controls = sweepPathControls(geometry);
assert.deepEqual(
  controls.vertices.map((v) => v.id),
  geometry.path.map((n) => n.id),
);
assert.equal(controls.edges.length, geometry.path.length - 1);
assert.equal(controls.faces.length, 0);
controls.vertices[0].position[0] = 99;
assert.deepEqual(
  geometry,
  before,
  'Disposable pick coordinates do not alias source',
);
const recipe = controlPropFixture();
recipe.parts[0].geometry = geometry;
const source = JSON.stringify(recipe);
const operations = sweepPathMove(
  recipe.parts[0].id,
  geometry,
  geometry.path[1].id,
  [0.1, 0.45, 0],
);
const edited = applyModelOperations(source, operations);
const result = JSON.parse(edited);
assert.deepEqual(result.parts[0].geometry.path[1].position, [0.1, 0.45, 0]);
result.parts[0].geometry.path[1].position = before.path[1].position;
assert.deepEqual(
  result,
  recipe,
  'No profile, UV, taper, roll or identity changes',
);
assert.notEqual(
  buildModelArtifact(edited).artifactHash,
  buildModelArtifact(source).artifactHash,
);
assert.deepEqual(geometry, before);
assert.throws(
  () => sweepPathMove('part:vessel', geometry, 'path:missing', [0, 0, 0]),
  /已失效/,
);
assert.throws(() =>
  sweepPathMove('part:vessel', geometry, geometry.path[1].id, [NaN, 0, 0]),
);
assert.throws(() =>
  sweepPathMove(
    'part:vessel',
    geometry,
    geometry.path[1].id,
    geometry.path[0].position,
  ),
);
console.log(
  JSON.stringify({
    result: 'passed',
    stablePathIdentity: true,
    sharedReducer: true,
    sourceUnchanged: true,
    staleAndInvalidRejected: true,
    viewportTested: false,
  }),
);
