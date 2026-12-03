import assert from 'node:assert/strict';
import { sampleAnimationCrossfade } from '../studio/animation/animation-crossfade.ts';
import { type AnimationCrossfade } from '../studio/contracts/animation-bindings.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import { interpolateAnimationRotation } from '../studio/animation/animation-sampler.ts';
const source: AnimationSource = {
  schemaVersion: '1.0.0',
  animationId: 'animation:blend',
  ticksPerSecond: 60,
  nodes: [
    {
      id: 'node:root',
      parentId: null,
      pose: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
  skeletons: [],
  skins: [],
  clips: [
    {
      id: 'clip:a',
      durationTicks: 20,
      tracks: [
        {
          id: 'track:a',
          target: { kind: 'node', id: 'node:root' },
          path: 'translation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:a0', tick: 0, value: [0, 0, 0] },
            { id: 'key:a1', tick: 20, value: [20, 0, 0] },
          ],
        },
      ],
    },
    {
      id: 'clip:b',
      durationTicks: 20,
      tracks: [
        {
          id: 'track:b',
          target: { kind: 'node', id: 'node:root' },
          path: 'translation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:b0', tick: 0, value: [20, 0, 0] },
            { id: 'key:b1', tick: 20, value: [40, 0, 0] },
          ],
        },
        {
          id: 'track:r',
          target: { kind: 'node', id: 'node:root' },
          path: 'rotation',
          interpolation: 'STEP',
          keys: [{ id: 'key:r', tick: 0, value: [0, 0, 1, 0] }],
        },
        {
          id: 'track:s',
          target: { kind: 'node', id: 'node:root' },
          path: 'scale',
          interpolation: 'STEP',
          keys: [{ id: 'key:s', tick: 0, value: [3, 3, 3] }],
        },
      ],
    },
  ],
};
const state = {
  schemaVersion: '1.0.0' as const,
  instanceId: 'animation-instance:a',
  animationId: source.animationId,
  clipId: 'clip:a',
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: false,
};
const transition: AnimationCrossfade = {
  schemaVersion: '1.0.0',
  from: state,
  to: { ...state, instanceId: 'animation-instance:b', clipId: 'clip:b' },
  startTick: 0,
  durationTicks: 20,
};
const before = JSON.stringify({ source, transition });
const start = sampleAnimationCrossfade(source, transition, 0),
  mid = sampleAnimationCrossfade(source, transition, 10),
  end = sampleAnimationCrossfade(source, transition, 20);
assert.equal(start.weight, 0);
assert.deepEqual(start.poses[0].pose.translation, [0, 0, 0]);
assert.equal(mid.weight, 0.5);
assert.deepEqual(mid.poses[0].pose.translation, [20, 0, 0]);
assert.deepEqual(mid.poses[0].pose.scale, [2, 2, 2]);
assert(Math.abs(mid.poses[0].pose.rotation[2] - Math.SQRT1_2) < 1e-12);
assert(Math.abs(mid.poses[0].pose.rotation[3] - Math.SQRT1_2) < 1e-12);
assert(end.complete);
assert.deepEqual(end.poses[0].pose.translation, [40, 0, 0]);
assert.deepEqual(
  sampleAnimationCrossfade(source, transition, 100).poses,
  end.poses,
);
for (const tick of [0, 3, 10, 19, 20, 40])
  assert.deepEqual(
    sampleAnimationCrossfade(
      source,
      JSON.parse(JSON.stringify(transition)),
      tick,
    ),
    sampleAnimationCrossfade(source, transition, tick),
  );
const independent = structuredClone(transition);
independent.from.playing = false;
independent.to.speed.numerator = 2;
independent.to.loop = true;
const clocks = sampleAnimationCrossfade(source, independent, 15);
assert.equal(clocks.fromSourceTick, 0);
assert.equal(clocks.toSourceTick, 10);
assert.equal(
  sampleAnimationCrossfade(source, { ...transition, durationTicks: 0 }, 0)
    .weight,
  1,
);
assert.deepEqual(
  interpolateAnimationRotation([0, 0, 0, 1], [0, 0, 0, -1], 0.5),
  [0, 0, 0, 1],
);
for (const invalid of [-1, NaN, Infinity, 0.5])
  assert.throws(() =>
    sampleAnimationCrossfade(
      source,
      { ...transition, durationTicks: invalid },
      1,
    ),
  );
assert.throws(() => sampleAnimationCrossfade(source, transition, -1));
assert.throws(() =>
  sampleAnimationCrossfade(
    source,
    { ...transition, to: { ...transition.to, simulationTicksPerSecond: 30 } },
    1,
  ),
);
assert.equal(JSON.stringify({ source, transition }), before);
console.log(
  'PASS P49 crossfade analytic TRS, shortest arc, independent clocks, endpoints, zero duration, large step, serialization, invalid timing and immutability',
);
