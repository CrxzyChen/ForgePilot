import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { AnimationFrameCache } from '../studio/animation/animation-frame-cache.ts';
import { sampleAnimationInstance } from '../studio/animation/animation-instance-sampling.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import type { AnimationInstance } from '../studio/contracts/animation-bindings.ts';
const f = JSON.parse(readFileSync(process.argv[2], 'utf8')) as {
  source: AnimationSource;
  states: AnimationInstance[];
  tick: number;
};
const hash = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
const revision = hash(f.source),
  cache = new AnimationFrameCache();
for (const state of f.states)
  assert.deepEqual(
    cache.sample(f.source, revision, state, f.tick),
    sampleAnimationInstance(f.source, state, f.tick),
  );
assert.equal(cache.sampled, 2);
assert.equal(cache.reused, 254);
const first = cache.sample(f.source, revision, f.states[0], f.tick);
first.poses[0].pose.translation[0] = 999;
assert.deepEqual(
  cache.sample(f.source, revision, f.states[0], f.tick),
  sampleAnimationInstance(f.source, f.states[0], f.tick),
);
assert.throws(
  () =>
    cache.sample(
      f.source,
      revision,
      { ...f.states[0], animationId: 'animation:invalid' },
      f.tick,
    ),
  /SOURCE/,
);
assert.throws(
  () =>
    cache.sample(
      f.source,
      revision,
      { ...f.states[0], anchorTick: f.tick + 1 },
      f.tick,
    ),
  /anchor/,
);
const changed = structuredClone(f.source);
changed.clips[0].tracks[0].keys[0].value[0] += 1;
assert.notDeepEqual(
  cache.sample(changed, hash(changed), f.states[0], f.tick),
  sampleAnimationInstance(f.source, f.states[0], f.tick),
);
assert.equal(cache.sampled, 3);
const full = new AnimationFrameCache();
for (let i = 0; i < 4097; i++) {
  const state = { ...f.states[0], playing: false, positionTick: i / 5000 };
  assert.deepEqual(
    full.sample(f.source, revision, state, f.tick),
    sampleAnimationInstance(f.source, state, f.tick),
  );
}
assert.equal(full.sampled, 4097);
full.sample(
  f.source,
  revision,
  { ...f.states[0], playing: false, positionTick: 4096 / 5000 },
  f.tick,
);
assert.equal(full.sampled, 4098);
const fresh = new AnimationFrameCache();
fresh.sample(f.source, revision, f.states[0], f.tick);
assert.equal(fresh.sampled, 1);
const evidence = mkdtempSync(resolve('artifacts/p52-frame-cache-'));
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      instances: 256,
      uniqueSamples: 2,
      revisionSeparates: true,
      invalidPeerRejected: true,
      mutationIsolation: true,
      capacityFallback: true,
      newFrameEmpty: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS frame cache source revisions, phase reuse, isolation and bounded fallback: ' +
    evidence,
);
