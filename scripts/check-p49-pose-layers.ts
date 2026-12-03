import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { composeAnimationPoseLayers, type AnimationPoseLayer } from '../studio/animation/animation-pose-layers.ts';
import type { AnimationSample } from '../studio/animation/animation-sampler.ts';
import type { AnimationQuaternion } from '../studio/contracts/animation-source.ts';
const identity: AnimationQuaternion = [0, 0, 0, 1];
const base: AnimationSample['poses'] = ['pelvis', 'spine', 'hand'].map(
  (id, i) => ({
    id: 'bone:' + id,
    kind: 'bone',
    pose: { translation: [0, i, 0], scale: [1, 1, 1], rotation: [...identity] },
  }),
);
const aim = structuredClone(base);
aim.forEach((p) => {
  p.pose.translation[0] = 8;
  p.pose.rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
});
const layer: AnimationPoseLayer = {
  id: 'layer:upper',
  mode: 'override',
  weight: 0.5,
  mask: [
    { id: 'bone:spine', kind: 'bone', weight: 1 },
    { id: 'bone:hand', kind: 'bone', weight: 0.5 },
  ],
  poses: aim,
};
const prior = JSON.stringify({ base, layer });
const output = composeAnimationPoseLayers(base, [layer]);
assert.deepEqual(output[0], base[0]);
assert.equal(output[1].pose.translation[0], 4);
assert.equal(output[2].pose.translation[0], 2);
assert(Math.abs(output[1].pose.rotation[2] - Math.sin(Math.PI / 8)) < 1e-12);
assert(Math.abs(output[2].pose.rotation[2] - Math.sin(Math.PI / 16)) < 1e-12);
assert.equal(JSON.stringify({ base, layer }), prior);
assert.deepEqual(
  composeAnimationPoseLayers(base, [{ ...layer, mask: [] }]),
  base,
);
assert.deepEqual(
  composeAnimationPoseLayers(base, [{ ...layer, weight: 0 }]),
  base,
);
const replaced = composeAnimationPoseLayers(base, [
  { ...layer, weight: 1, mask: null },
]);
replaced.forEach((p, i) => {
  assert.deepEqual(p.pose.translation, aim[i].pose.translation);
  assert.deepEqual(p.pose.scale, aim[i].pose.scale);
  p.pose.rotation.forEach((v, j) =>
    assert(Math.abs(v - aim[i].pose.rotation[j]) < 1e-12),
  );
});
const reference = structuredClone(base),
  additive = structuredClone(base),
  rotated = structuredClone(base);
reference[1].pose.rotation = [
  0,
  Math.sin(Math.PI / 8),
  0,
  Math.cos(Math.PI / 8),
];
additive[1].pose.rotation = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
rotated[1].pose.rotation = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
reference[1].pose.scale = [2, 2, 2];
additive[1].pose.scale = [6, 6, 6];
additive[1].pose.translation = [4, 3, 0];
const delta: AnimationPoseLayer = {
  id: 'layer:recoil',
  mode: 'additive',
  weight: 0.5,
  mask: layer.mask,
  poses: additive,
  reference,
};
const mixed = composeAnimationPoseLayers(rotated, [delta])[1].pose;
assert.deepEqual(mixed.translation, [2, 2, 0]);
assert.deepEqual(mixed.scale, [2, 2, 2]);
// X(90) * Y(22.5) is noncommutative; check all four quaternion components.
const expected = [
  Math.SQRT1_2 * Math.cos(Math.PI / 16),
  Math.SQRT1_2 * Math.sin(Math.PI / 16),
  Math.SQRT1_2 * Math.sin(Math.PI / 16),
  Math.SQRT1_2 * Math.cos(Math.PI / 16),
];
mixed.rotation.forEach((v, i) => assert(Math.abs(v - expected[i]) < 1e-12));
assert.deepEqual(
  composeAnimationPoseLayers(base, JSON.parse(JSON.stringify([layer, delta]))),
  composeAnimationPoseLayers(base, [layer, delta]),
);
assert.notDeepEqual(
  composeAnimationPoseLayers(base, [layer, delta]),
  composeAnimationPoseLayers(base, [delta, layer]),
);
assert.throws(() =>
  composeAnimationPoseLayers(base, [{ ...layer, weight: NaN }]),
);
assert.throws(() => composeAnimationPoseLayers(base, [layer, layer]));
assert.throws(() =>
  composeAnimationPoseLayers(base, [
    { ...layer, mask: [{ kind: 'bone', id: 'bone:missing', weight: 1 }] },
  ]),
);
assert.throws(() =>
  composeAnimationPoseLayers(base, [{ ...layer, poses: aim.slice(1) }]),
);
const singular = structuredClone(reference);
singular[0].pose.scale[0] = 0;
assert.throws(() =>
  composeAnimationPoseLayers(base, [
    { ...delta, weight: 0, reference: singular },
  ]),
);
console.log(
  'PASS local layers: explicit weighted masks, ordered overrides, noncommutative additive TRS, JSON restore, no mutation and invalid inputs',
);

const combinations: { base: typeof base; layers: AnimationPoseLayer[] }[] = [
  { base, layers: [] },
  { base, layers: [layer] },
  { base, layers: [{ ...layer, mask: [] }] },
  { base, layers: [{ ...layer, weight: 0 }] },
  { base, layers: [{ ...layer, weight: 1, mask: null }] },
  { base: rotated, layers: [delta] },
  { base, layers: [layer, delta] },
  { base, layers: [delta, layer] },
  { base, layers: [{ ...delta, weight: 1 }] },
];
const opposite = structuredClone(additive);
opposite[1].pose.rotation = opposite[1].pose.rotation.map(
  (v) => -v,
) as AnimationQuaternion;
combinations.push({ base: rotated, layers: [{ ...delta, poses: opposite }] });
const invalidCases = [
  { base, layers: [{ ...layer, weight: 2 }] },
  { base, layers: [layer, layer] },
  {
    base,
    layers: [
      { ...layer, mask: [{ kind: 'bone', id: 'bone:missing', weight: 1 }] },
    ],
  },
  { base, layers: [{ ...layer, poses: aim.slice(1) }] },
  { base, layers: [{ ...delta, weight: 0, reference: singular }] },
];
const evidence = mkdtempSync(resolve('artifacts/p49-native-pose-layers-'));
const fixture = join(evidence, 'fixture.json');
writeFileSync(
  fixture,
  JSON.stringify({
    cases: combinations.map((c) => ({
      ...c,
      expected: composeAnimationPoseLayers(c.base, c.layers),
    })),
    invalid: invalidCases,
  }),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_pose_layers::tests::matches_typescript_layers',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_POSE_LAYERS_FIXTURE: fixture },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS native local layer parity: ten compositions, five invalid cases, 1e-12 tolerance: ' +
    evidence,
);
