import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { sampleAnimationRootMotion, composeAnimationRootMotion, type AnimationRootMotionDelta } from '../studio/animation/animation-root-motion.ts';
import { controlAnimationInstance } from '../studio/animation/animation-instance.ts';
import { type AnimationInstance } from '../studio/contracts/animation-bindings.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
const target = { kind: 'node' as const, id: 'node:root' };
const source: AnimationSource = {
  schemaVersion: '1.0.0',
  animationId: 'animation:root-test',
  ticksPerSecond: 60,
  nodes: [
    {
      id: target.id,
      parentId: null,
      pose: {
        translation: [2, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
  skeletons: [],
  skins: [],
  clips: [
    {
      id: 'clip:turn',
      durationTicks: 10,
      tracks: [
        {
          id: 'track:move',
          target,
          path: 'translation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:move-start', tick: 0, value: [2, 0, 0] },
            { id: 'key:move-end', tick: 10, value: [3, 0, 0] },
          ],
        },
        {
          id: 'track:turn',
          target,
          path: 'rotation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:turn-start', tick: 0, value: [0, 0, 0, 1] },
            {
              id: 'key:turn-end',
              tick: 10,
              value: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
            },
          ],
        },
      ],
    },
  ],
};
parseAnimationSource(JSON.stringify(source));
const state: AnimationInstance = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:walker',
  animationId: source.animationId,
  clipId: 'clip:turn',
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: true,
};
const identity: AnimationRootMotionDelta = {
  translation: [0, 0, 0],
  rotation: [0, 0, 0, 1],
};
function near(a: AnimationRootMotionDelta, b: AnimationRootMotionDelta) {
  a.translation.forEach((v, i) =>
    assert(Math.abs(v - b.translation[i]) < 1e-8, JSON.stringify({ a, b })),
  );
  const dot = a.rotation.reduce((sum, v, i) => sum + v * b.rotation[i], 0);
  assert(Math.abs(Math.abs(dot) - 1) < 1e-8, JSON.stringify({ a, b }));
}
const sample = (from: number, to: number, s = state) =>
  sampleAnimationRootMotion(source, s, target, from, to);
near(sample(0, 10), {
  translation: [1, 0, 0],
  rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
});
near(sample(0, 20), { translation: [1, 1, 0], rotation: [0, 0, 1, 0] });
near(sample(0, 40), identity);
near(sample(0, 4000000), identity);
near(sample(0, 0), identity);
near(sample(10, 20), sample(0, 10));
const cases = [];
for (const speed of [
  { numerator: 1, denominator: 1 },
  { numerator: 1, denominator: 3 },
  { numerator: 16, denominator: 1 },
]) {
  const playback = { ...state, speed };
  let accumulated = identity;
  for (let tick = 0; tick < 135; tick++)
    accumulated = composeAnimationRootMotion(
      accumulated,
      sample(tick, tick + 1, playback),
    );
  const full = sample(0, 135, playback);
  near(accumulated, full);
  near(
    composeAnimationRootMotion(
      sample(0, 61, playback),
      sample(61, 135, JSON.parse(JSON.stringify(playback))),
    ),
    full,
  );
  cases.push({ state: playback, from: 0, to: 135, expected: full });
}
near(sample(0, 100, { ...state, loop: false }), sample(0, 10));
near(sample(20, 100, { ...state, loop: false }), identity);
near(sample(0, 100, { ...state, playing: false }), identity);
near(
  sample(0, 100, { ...state, speed: { numerator: 0, denominator: 1 } }),
  identity,
);
const paused = controlAnimationInstance(source, state, 7, { kind: 'pause' });
near(sample(7, 50, paused), identity);
const resumed = controlAnimationInstance(source, paused, 50, { kind: 'play' });
near(sample(50, 60, resumed), sample(7, 17));
const sought = controlAnimationInstance(source, state, 20, {
  kind: 'seek',
  positionTick: 5,
});
near(sample(20, 25, sought), sample(5, 10));
assert.throws(() => sample(19, 20, sought), /anchor/);
assert.throws(() => sample(2, 1), /interval/);
const invalid = structuredClone(source);
invalid.nodes[0].parentId = 'node:parent';
assert.throws(
  () => sampleAnimationRootMotion(invalid, state, target, 0, 1),
  /hierarchy root/,
);
invalid.nodes[0].parentId = null;
invalid.nodes[0].pose.scale = [2, 2, 2];
assert.throws(
  () => sampleAnimationRootMotion(invalid, state, target, 0, 1),
  /unscaled/,
);
for (const playback of [
  state,
  { ...state, loop: false },
  { ...state, playing: false },
  { ...state, speed: { numerator: 0, denominator: 1 } },
  paused,
  resumed,
  sought,
]) {
  const from = playback.anchorTick;
  for (const span of [0, 1, 10, 40, 135])
    cases.push({
      state: playback,
      from,
      to: from + span,
      expected: sample(from, from + span, playback),
    });
}
cases.push({ state, from: 0, to: 4000000, expected: sample(0, 4000000) });
const evidence = mkdtempSync(resolve('artifacts/p49-root-motion-'));
writeFileSync(
  join(evidence, 'root-motion.json'),
  JSON.stringify({ source, target, cases }, null, 2),
);
console.log(
  'PASS root motion turning loops, large intervals, restore, controls and target guards: ' +
    evidence,
);
