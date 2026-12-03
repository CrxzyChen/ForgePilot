import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createAnimationLayerInstance, advanceAnimationLayerInstance, controlAnimationLayerInstance, parseAnimationLayerInstance, sampleAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import { sampleAnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { source } = fixture;
const stack = fixture.cases.at(-1).stack;
const initial = createAnimationLayerInstance(
  source,
  stack,
  'animation-instance:object-a',
  { aim: 0.5 },
);
const original = JSON.stringify({ stack, initial });
const at30 = advanceAnimationLayerInstance(source, stack, initial, 30);
assert.deepEqual(
  sampleAnimationLayerInstance(source, stack, at30),
  sampleAnimationLayerStack(source, stack, 30, { aim: 0.5 }),
);
const paused = controlAnimationLayerInstance(source, stack, at30, 30, {
  kind: 'pause',
});
const later = advanceAnimationLayerInstance(source, stack, paused, 10000);
assert.deepEqual(
  sampleAnimationLayerInstance(source, stack, later),
  sampleAnimationLayerInstance(source, stack, paused),
);
const restored = parseAnimationLayerInstance(
  JSON.stringify(later),
  source,
  stack,
);
const resumed = controlAnimationLayerInstance(source, stack, restored, 10000, {
  kind: 'play',
});
assert.deepEqual(
  sampleAnimationLayerInstance(
    source,
    stack,
    advanceAnimationLayerInstance(source, stack, resumed, 10010),
  ),
  sampleAnimationLayerStack(source, stack, 40, { aim: 0.5 }),
);
const halfSpeed = controlAnimationLayerInstance(source, stack, initial, 0, {
  kind: 'speed',
  numerator: 1,
  denominator: 2,
});
assert.deepEqual(
  sampleAnimationLayerInstance(
    source,
    stack,
    advanceAnimationLayerInstance(source, stack, halfSpeed, 30),
  ),
  sampleAnimationLayerStack(source, stack, 15, { aim: 0.5 }),
);
const leaf = Object.keys(initial.playbacks)[0];
const individual = controlAnimationLayerInstance(
  source,
  stack,
  initial,
  0,
  { kind: 'seek', positionTick: 15 },
  leaf,
);
assert.equal(individual.playbacks[leaf].positionTick, 15);
for (const key of Object.keys(initial.playbacks).filter((id) => id !== leaf))
  assert.deepEqual(individual.playbacks[key], initial.playbacks[key]);
assert.throws(() =>
  controlAnimationLayerInstance(
    source,
    stack,
    initial,
    0,
    { kind: 'pause' },
    'animation-instance:missing',
  ),
);
assert.throws(() => advanceAnimationLayerInstance(source, stack, at30, 29));
assert.throws(() =>
  advanceAnimationLayerInstance(source, stack, initial, 1, { aim: 2 }),
);
for (const mutate of [
  (s: typeof initial) => {
    delete s.playbacks[leaf];
  },
  (s: typeof initial) => {
    s.playbacks[leaf].clipId = 'clip:missing';
  },
  (s: typeof initial) => {
    s.playbacks[leaf].anchorTick = 1;
  },
  (s: typeof initial) => {
    s.stackId = 'layer-stack:wrong';
  },
]) {
  const bad = structuredClone(initial);
  mutate(bad);
  assert.throws(() =>
    parseAnimationLayerInstance(JSON.stringify(bad), source, stack),
  );
}
assert.throws(() =>
  parseAnimationLayerInstance(' '.repeat(1024 * 1024 + 1), source, stack),
);
assert.equal(JSON.stringify({ stack, initial }), original);
const evidence = mkdtempSync(resolve('artifacts/p49-layer-instance-'));
const nativeCases = [
  initial,
  at30,
  paused,
  later,
  restored,
  resumed,
  advanceAnimationLayerInstance(source, stack, resumed, 10010),
  halfSpeed,
  advanceAnimationLayerInstance(source, stack, halfSpeed, 30),
  individual,
].map((state) => ({
  state,
  expected: sampleAnimationLayerInstance(source, stack, state).poses,
}));
const nativeInvalid = [
  { ...initial, stackId: 'layer-stack:wrong' },
  { ...initial, tick: -1 },
  { ...initial, parameters: { aim: 2 } },
  { ...initial, playbacks: {} },
  { ...initial, extra: true },
];
const nativePath = join(evidence, 'native.json');
writeFileSync(
  nativePath,
  JSON.stringify({ source, stack, cases: nativeCases, invalid: nativeInvalid }),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_layer_instance::tests::matches_typescript_instances',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_LAYER_INSTANCE_FIXTURE: nativePath },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      initial,
      paused,
      later,
      resumed,
      halfSpeed,
      individual,
      checks: [
        'shared sampling',
        'all-leaf pause/resume',
        'JSON restore',
        'rational speed',
        'individual leaf seek',
        'invalid state/control rejected',
        'immutable definitions and input',
      ],
    },
    null,
    2,
  ),
);
console.log(
  'PASS layer instance clocks, pause/resume, restore, rational speed and independent leaf control: ' +
    evidence,
);
