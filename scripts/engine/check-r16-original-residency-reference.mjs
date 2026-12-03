import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const policy = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const api = await import(pathToFileURL(policy.referenceModule).href);
const fixture = JSON.parse(readFileSync(policy.playbackFixture, 'utf8'));
const normalized = value => JSON.parse(JSON.stringify(value, (_key, item) => {
  if (typeof item === 'number') assert(Number.isFinite(item));
  return item;
}));
let actorReferences = 0;
for (const frame of fixture.frames) {
  const source = JSON.parse(readFileSync(join(frame.root, frame.sourcePath), 'utf8'));
  for (const actor of frame.actors) {
    const actual = frame.mode === 'layer'
      ? api.sampleAnimationLayerInstance(source, JSON.parse(readFileSync(join(frame.root, actor.binding.path), 'utf8')), actor.binding.state).poses
      : api.sampleAnimationMachine(source, actor.binding.checkpoint.state);
    assert.deepEqual(normalized(actual), actor.expected);
    actorReferences++;
  }
}
assert.equal(fixture.frames.length, 12);
assert.equal(actorReferences, 24);
console.log(JSON.stringify({ status: 'PASS_CURRENT_TS_EXACT_ORIGINAL_MACHINE_LAYER_POSES', frames: 12,
  actorReferences: 24, numericRepresentation: 'ORIGINAL_JSON_NEGATIVE_ZERO_TO_ZERO_NONFINITE_REJECTED',
  historicalProjectSdkAdmission: false }));
