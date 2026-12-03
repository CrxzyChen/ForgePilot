import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { mergeAnimationSource } from '../studio/animation/animation-source-merge.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { mergeAnimationModel } from '../studio/animation/animation-model-merge.ts';

const base = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const model = parseModelRecipe(
  readFileSync('tests/fixtures/animation/deformation-strip.model.json', 'utf8'),
);
const modelLocal = structuredClone(model),
  modelIncoming = structuredClone(model);
modelLocal.materials[0].baseColor = [0.8, 0.2, 0.1, 1];
modelIncoming.parts[0].transform.translation = [2, 0, 0];
const modelMerged = mergeAnimationModel(model, modelLocal, modelIncoming);
assert.deepEqual(modelMerged.model?.materials[0].baseColor, [0.8, 0.2, 0.1, 1]);
assert.deepEqual(modelMerged.model?.parts[0].transform.translation, [2, 0, 0]);
modelIncoming.materials[0].baseColor = [0.1, 0.2, 0.8, 1];
assert.equal(mergeAnimationModel(model, modelLocal, modelIncoming).model, null);
const saved = JSON.stringify(base);
const local = structuredClone(base),
  incoming = structuredClone(base);
local.nodes[0].pose.translation = [2, 0, 0];
incoming.clips[0].durationTicks = 120;
incoming.clips[0].tracks.reverse();
const merged = mergeAnimationSource(base, local, incoming);
assert(merged.source);
assert.deepEqual(merged.source.nodes[0].pose.translation, [2, 0, 0]);
assert.equal(merged.source.clips[0].durationTicks, 120);
assert.equal(JSON.stringify(base), saved);

incoming.nodes[0].pose.translation = [0, 3, 0];
const conflicting = mergeAnimationSource(base, local, incoming);
assert.equal(conflicting.source, null);
assert(
  conflicting.conflicts.some(
    (item) => item.path === '/nodes/node:marker/pose/translation',
  ),
);
const deleted = structuredClone(base);
deleted.clips = [];
const edited = structuredClone(base);
edited.clips[0].durationTicks = 120;
assert(
  mergeAnimationSource(base, edited, deleted).conflicts.some((item) =>
    item.reason.includes('Deletion'),
  ),
);
assert.deepEqual(mergeAnimationSource(base, base, deleted).source?.clips, []);

const a = structuredClone(base),
  b = structuredClone(base);
a.nodes[0].id = 'node:renamed';
for (const track of a.clips[0].tracks)
  if (track.target.id === 'node:marker') track.target.id = 'node:renamed';
b.clips[0].tracks.push({
  id: 'track:added',
  target: { kind: 'node', id: 'node:marker' },
  path: 'rotation',
  interpolation: 'LINEAR',
  keys: [{ id: 'key:added', tick: 0, value: [0, 0, 0, 1] }],
});
const dangling = mergeAnimationSource(base, a, b);
assert.equal(dangling.source, null);
assert(dangling.diagnostics.length > 0);
const changedRate = structuredClone(base);
changedRate.ticksPerSecond = 30;
assert.equal(mergeAnimationSource(base, base, changedRate).source, null);
console.log(
  'PASS animation three-way merge: independent edits, semantic order, atomic tuples, deletion/edit conflicts, removed target diagnostics and explicit timebase migration.',
);
