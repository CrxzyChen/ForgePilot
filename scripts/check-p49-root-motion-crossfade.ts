import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { composeAnimationRootMotion, sampleAnimationCrossfadeRootMotion } from '../studio/animation/animation-root-motion.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import type { AnimationCrossfade } from '../studio/contracts/animation-bindings.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const source: AnimationSource = structuredClone(fixture.source);
const slow = source.clips[0];
slow.tracks = slow.tracks.filter((t) => t.path === 'translation');
slow.tracks[0].keys[1].value = [12, 0, 0];
const fast = structuredClone(slow);
fast.id = 'clip:fast';
fast.tracks[0].id = 'track:fast';
fast.tracks[0].keys[0].id = 'key:fast-start';
fast.tracks[0].keys[1].id = 'key:fast-end';
fast.tracks[0].keys[0].value = [102, 0, 0];
fast.tracks[0].keys[1].value = [132, 0, 0];
source.clips.push(fast);
const transition: AnimationCrossfade = {
  schemaVersion: '1.0.0',
  from: fixture.cases[0].state,
  to: { ...fixture.cases[0].state, clipId: fast.id },
  startTick: 0,
  durationTicks: 4,
};
const sample = (from: number, to: number, t = transition) =>
  sampleAnimationCrossfadeRootMotion(source, t, fixture.target, from, to);
const before = JSON.stringify({ source, transition });
assert.equal(sample(0, 4).translation[0], 8);
assert.equal(sample(0, 10).translation[0], 26);
assert.equal(
  sample(0, 4, { ...transition, durationTicks: 0 }).translation[0],
  12,
);
assert.equal(
  sample(0, 4, { ...transition, to: { ...transition.to, playing: false } })
    .translation[0],
  2,
);
const full = sample(0, 35);
const restored = composeAnimationRootMotion(
  sample(0, 2),
  sample(2, 35, JSON.parse(JSON.stringify(transition))),
);
assert.deepEqual(full, restored);
assert.equal(JSON.stringify({ source, transition }), before);
assert.throws(() => sample(0, 4097), /budget/);
assert.throws(() => sample(1.5, 4), /fixed ticks/);
assert.throws(() => sample(4, 3), /fixed ticks/);
assert.throws(
  () =>
    sample(0, 4, {
      ...transition,
      to: { ...transition.to, simulationTicksPerSecond: 30 },
    }),
  /clock/,
);
const evidence = mkdtempSync(resolve('artifacts/p49-root-crossfade-'));
const turning: AnimationSource = structuredClone(fixture.source);
turning.nodes[0].pose.translation = [0, 0, 0];
turning.clips[0].tracks = turning.clips[0].tracks.filter(
  (t) => t.path === 'rotation',
);
const turnTransition: AnimationCrossfade = {
  ...transition,
  to: { ...transition.from, speed: { numerator: 2, denominator: 1 } },
};
const turn = sampleAnimationCrossfadeRootMotion(
  turning,
  turnTransition,
  fixture.target,
  0,
  4,
);
assert(Math.abs(turn.rotation[2] - Math.sin((54 * Math.PI) / 360)) < 1e-10);
assert(Math.abs(turn.rotation[3] - Math.cos((54 * Math.PI) / 360)) < 1e-10);
const turnFull = sampleAnimationCrossfadeRootMotion(
  turning,
  turnTransition,
  fixture.target,
  0,
  35,
);
const turnSplit = composeAnimationRootMotion(
  sampleAnimationCrossfadeRootMotion(
    turning,
    turnTransition,
    fixture.target,
    0,
    3,
  ),
  sampleAnimationCrossfadeRootMotion(
    turning,
    turnTransition,
    fixture.target,
    3,
    35,
  ),
);
turnFull.rotation.forEach((v, i) =>
  assert(Math.abs(v - turnSplit.rotation[i]) < 1e-10),
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      source,
      transition,
      target: fixture.target,
      full,
      restored,
      turning,
      turnTransition,
      turnFull,
    },
    null,
    2,
  ),
);
console.log(
  'PASS root crossfade velocity, offset independence, pause, instant transition, loop, restore and budgets: ' +
    evidence,
);
