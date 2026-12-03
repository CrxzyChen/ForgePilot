import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnimationMorph } from '../studio/animation/animation-morph-parser.ts';
import { deformAnimationMorph, sampleAnimationMorphWeights, type AnimationMorphSet, type MorphVertex } from '../studio/animation/animation-morph.ts';
import { controlAnimationInstance } from '../studio/animation/animation-instance.ts';
import { type AnimationInstance } from '../studio/contracts/animation-bindings.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';

// Analytic two-expression fixture, authored here; no external asset license.
const source: AnimationSource = {
  schemaVersion: '1.1.0',
  animationId: 'animation:expression',
  ticksPerSecond: 60,
  nodes: [
    {
      id: 'node:face',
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
      id: 'clip:smile',
      durationTicks: 60,
      tracks: [
        {
          id: 'track:face-motion',
          target: { kind: 'node', id: 'node:face' },
          path: 'translation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:face-start', tick: 0, value: [0, 0, 0] },
            { id: 'key:face-end', tick: 60, value: [1, 0, 0] },
          ],
        },
      ],
    },
  ],
};
parseAnimationSource(JSON.stringify(source));
const state: AnimationInstance = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:face',
  animationId: source.animationId,
  clipId: 'clip:smile',
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: false,
};
const mesh = {
  resourceId: 'resource:face',
  partId: 'part:face',
  sourceHash: 'a'.repeat(64),
  vertexIds: ['vertex:left', 'vertex:right'],
};
const raw: AnimationMorphSet = {
  schemaVersion: '1.0.0',
  id: 'morph-set:face',
  animationId: source.animationId,
  meshResourceId: mesh.resourceId,
  meshPartId: mesh.partId,
  meshSourceHash: mesh.sourceHash,
  targets: [
    {
      id: 'morph-target:smile',
      name: 'Smile',
      defaultWeight: 0,
      deltas: [
        {
          vertexId: 'vertex:left',
          position: [0, 2, 0],
          normal: [0, 1, 0],
          tangent: [0, 1, 0],
        },
      ],
    },
    {
      id: 'morph-target:width',
      name: 'Width',
      defaultWeight: -0.5,
      deltas: [{ vertexId: 'vertex:left', position: [2, 0, 0] }],
    },
  ],
  tracks: [
    {
      id: 'track:smile',
      clipId: 'clip:smile',
      targetId: 'morph-target:smile',
      interpolation: 'LINEAR',
      keys: [
        { id: 'key:start', tick: 0, value: 0 },
        { id: 'key:end', tick: 60, value: 1 },
      ],
    },
  ],
};
const set = parseAnimationMorph(JSON.stringify(raw), source, mesh);
const vertices: MorphVertex[] = [
  {
    id: 'vertex:right',
    position: [1, 0, 0],
    normal: [0, 0, 1],
    tangent: [1, 0, 0, -1],
  },
  {
    id: 'vertex:left',
    position: [-1, 0, 0],
    normal: [0, 0, 1],
    tangent: [1, 0, 0, 1],
  },
];
const original = JSON.stringify({ set, vertices, state });
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
for (let tick = 0; tick <= 120; tick++) {
  const { weights } = sampleAnimationMorphWeights(set, source, state, tick);
  const w = Math.min(tick / 60, 1);
  near(weights['morph-target:smile'], w);
  const deformed = deformAnimationMorph(set, vertices, weights);
  assert.deepEqual(deformed[0].position, [-2, 2 * w, 0]);
  near(deformed[0].normal![1], w / Math.hypot(w, 1));
  near(deformed[0].tangent![0], 1 / Math.hypot(w, 1));
  assert.equal(deformed[1].tangent![3], -1);
  assert.deepEqual(deformed[1], vertices[0]);
  assert.deepEqual(
    deformAnimationMorph(
      { ...set, targets: [...set.targets].reverse() },
      [...vertices].reverse(),
      weights,
    ),
    deformed,
  );
}
assert.equal(JSON.stringify({ set, vertices, state }), original);
near(
  sampleAnimationMorphWeights(set, source, { ...state, loop: true }, 75)
    .weights['morph-target:smile'],
  0.25,
);
near(
  sampleAnimationMorphWeights(
    set,
    source,
    { ...state, speed: { numerator: 1, denominator: 2 } },
    1,
  ).weights['morph-target:smile'],
  1 / 120,
);
const paused = controlAnimationInstance(source, state, 15, { kind: 'pause' });
near(
  sampleAnimationMorphWeights(set, source, paused, 99).weights[
    'morph-target:smile'
  ],
  0.25,
);
const resumed = controlAnimationInstance(
  source,
  JSON.parse(JSON.stringify(paused)),
  40,
  { kind: 'play' },
);
near(
  sampleAnimationMorphWeights(set, source, resumed, 55).weights[
    'morph-target:smile'
  ],
  0.5,
);
assert.throws(
  () => sampleAnimationMorphWeights(set, source, resumed, 39),
  /anchor/,
);
const step = structuredClone(set);
step.tracks[0].interpolation = 'STEP';
near(
  sampleAnimationMorphWeights(step, source, state, 59).weights[
    'morph-target:smile'
  ],
  0,
);
near(
  sampleAnimationMorphWeights(step, source, state, 60).weights[
    'morph-target:smile'
  ],
  1,
);
const cubic = structuredClone(set);
cubic.tracks[0].interpolation = 'CUBICSPLINE';
cubic.tracks[0].keys = [
  { id: 'key:start', tick: 0, value: 0, inTangent: 0, outTangent: 0.2 },
  { id: 'key:end', tick: 60, value: 0, inTangent: -0.2, outTangent: 0 },
];
parseAnimationMorph(JSON.stringify(cubic), source, mesh);
// Hermite midpoint: span * (.125 * .2 + -.125 * -.2) = 3, not clamped.
near(
  sampleAnimationMorphWeights(cubic, source, state, 30).weights[
    'morph-target:smile'
  ],
  3,
);
const invalid: AnimationMorphSet[] = [];
const reject = (edit: (v: AnimationMorphSet) => void, pattern: RegExp) => {
  const v = structuredClone(set);
  edit(v);
  invalid.push(v);
  assert.throws(
    () => parseAnimationMorph(JSON.stringify(v), source, mesh),
    pattern,
  );
};
reject((v) => (v.meshSourceHash = 'b'.repeat(64)), /revision mismatch/);
reject(
  (v) => v.targets[0].deltas.push(v.targets[0].deltas[0]),
  /duplicate vertex/,
);
reject((v) => (v.targets[0].deltas[0].vertexId = 'vertex:missing'), /Unknown/);
reject(
  (v) => v.tracks.push({ ...v.tracks[0], id: 'track:duplicate' }),
  /Duplicate clip/,
);
reject((v) => (v.tracks[0].keys[1].tick = 0), /increase/);
reject((v) => (v.tracks[0].keys[1].tick = 61), /duration/);
reject(
  (v) => (v.tracks[0].interpolation = 'CUBICSPLINE'),
  /both per-tick tangents/,
);
reject((v) => (v.tracks[0].keys[0].inTangent = 1), /forbids tangents/);
reject((v) => (v.tracks[0].keys[0].id = v.targets[0].id), /Duplicate semantic/);
reject((v) => (v.targets[0].defaultWeight = 1000001), /ANIMATION_MORPH_SHAPE/);
assert.throws(
  () => deformAnimationMorph(set, vertices, { 'morph-target:missing': 1 }),
  /WEIGHT/,
);
assert.throws(
  () => deformAnimationMorph(set, vertices, { 'morph-target:smile': NaN }),
  /WEIGHT/,
);
assert.throws(
  () => deformAnimationMorph(set, [...vertices, vertices[0]], {}),
  /VERTICES/,
);
const bad = structuredClone(vertices);
bad[0].tangent![3] = 0;
assert.throws(() => deformAnimationMorph(set, bad, {}), /BASE_VERTEX/);
assert.deepEqual(parseAnimationMorph(JSON.stringify(set), source, mesh), set);
const artifact = mkdtempSync(join('artifacts', 'p51-morph-core-'));
const samples = [set, step, cubic].flatMap((morph) =>
  [
    state,
    { ...state, loop: true },
    { ...state, speed: { numerator: 1, denominator: 2 } },
    paused,
    resumed,
  ].flatMap((playback) =>
    Array.from({ length: 121 }, (_, tick) => tick)
      .filter((tick) => tick >= playback.anchorTick)
      .map((tick) => ({
        morph,
        state: playback,
        tick,
        expected: sampleAnimationMorphWeights(morph, source, playback, tick),
      })),
  ),
);
writeFileSync(
  join(artifact, 'native-fixture.json'),
  JSON.stringify({ source, mesh, morph: set, samples, invalid }),
);
writeFileSync(
  join(artifact, 'result.json'),
  JSON.stringify(
    {
      schemaVersion: '1.0.0',
      passed: true,
      frames: 121,
      checks: [
        'signed independent weights',
        'linear/step/cubic overshoot',
        'fractional speed/pause/loop',
        'JSON playback restore',
        'normal/tangent/handedness',
        'stable semantic ordering',
        'immutable inputs',
        'stale mesh/invalid references/budgets',
      ],
      limitations: [
        'Core only; import, MCP edits, renderer, native Player and visual acceptance remain pending.',
      ],
    },
    null,
    2,
  ),
);
console.log(`Morph core passed: ${artifact}`);
