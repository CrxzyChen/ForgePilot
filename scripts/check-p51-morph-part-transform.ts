import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileAnimationMorphGpuInput } from '../studio/animation/animation-morph-gpu-input.ts';
import type { AnimationMorphSet } from '../studio/animation/animation-morph.ts';
const matrix = [0, 2, 0, 0, -3, 1, 0, 0, 0, 0, 0.5, 0, 7, 8, 9, 1];
const set: AnimationMorphSet = {
  schemaVersion: '1.0.0',
  id: 'morph-set:part-frame',
  animationId: 'animation:part-frame',
  meshResourceId: 'mesh:part-frame',
  meshPartId: 'part:face',
  meshSourceHash: 'a'.repeat(64),
  tracks: [],
  targets: [
    {
      id: 'morph-target:expression',
      name: 'Expression',
      defaultWeight: 0,
      deltas: [
        {
          vertexId: 'vertex:a',
          position: [1, 0, 0],
          normal: [0, 1, 0],
          tangent: [0, 0, 1],
        },
      ],
    },
  ],
};
const base = new Uint8Array(3 * 128),
  view = new DataView(base.buffer),
  ids = ['vertex:a', 'vertex:a', 'vertex:b'];
for (let i = 0; i < 3; i++) {
  const n = i === 1 ? [-1, 0, 0] : [0, 0, 1];
  const fields = [
    7,
    i < 2 ? 10 : 8,
    9,
    1,
    ...n,
    0,
    0,
    1,
    0,
    i === 1 ? -1 : 1,
    ...n,
    0,
  ];
  fields.forEach((v, j) => view.setFloat32(i * 128 + j * 4, v, true));
  view.setFloat32(i * 128 + 80, 1, true);
}
const before = base.slice(),
  apply = compileAnimationMorphGpuInput(set, matrix);
const unit = (v: number[]) => {
  const length = Math.hypot(...v);
  return v.map((x) => x / length);
};
const samples = [
  -0.5,
  ...Array.from({ length: 61 }, (_, i) => i / 60),
  1.5,
  0,
  0.5,
].map((w) => {
  const weights = { 'morph-target:expression': w },
    actual = apply(base, ids, weights);
  const n = unit([-w / 3, 0, 2]),
    rawT = [0, 2, w * 0.5],
    dot = rawT.reduce((s, x, i) => s + x * n[i], 0),
    t = unit(rawT.map((x, i) => x - dot * n[i]));
  const expected = [
    [7, 10 + 2 * w, 9, 1, ...n, 0, ...t, 1, ...n, 0],
    [
      7,
      10 + 2 * w,
      9,
      1,
      -1,
      0,
      0,
      0,
      ...unit([0, 2, w * 0.5]),
      -1,
      -1,
      0,
      0,
      0,
    ],
    [7, 8, 9, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0],
  ];
  const output = new DataView(actual.buffer);
  expected.forEach((vertex, i) =>
    vertex.forEach((value, j) =>
      assert(
        Math.abs(output.getFloat32(i * 128 + j * 4, true) - value) < 2e-6,
        `weight ${w}, corner ${i}, field ${j}`,
      ),
    ),
  );
  for (let i = 0; i < 3; i++)
    assert.deepEqual(
      actual.slice(i * 128 + 64, (i + 1) * 128),
      base.slice(i * 128 + 64, (i + 1) * 128),
    );
  assert.deepEqual(base, before);
  return { weights, expected };
});
const legacy = compileAnimationMorphGpuInput(set)(base, ids, {
  'morph-target:expression': 0.5,
});
assert.equal(
  new DataView(legacy.buffer).getFloat32(0, true),
  7.5,
  'Regression fixture distinguishes omitted part frame',
);
for (const bad of [
  matrix.slice(0, 15),
  matrix.map((v, i) => (i === 15 ? 0 : v)),
  matrix.map((v, i) => (i === 5 ? Infinity : v)),
  Array.from({ length: 16 }, (_, i) => (i === 15 ? 1 : 0)),
])
  assert.throws(() => compileAnimationMorphGpuInput(set, bad));
const output = mkdtempSync(resolve('artifacts/p51-morph-part-transform-'));
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify(
    { matrix, targets: set.targets, base: [...base], ids, samples },
    null,
    2,
  ),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      samples: samples.length,
      rotation: true,
      nonUniformScale: true,
      shear: true,
      translationNotAppliedToDeltas: true,
      seamFrames: true,
      immutableBase: true,
      influencesUnchanged: true,
      scope:
        'Derived deformation core; scene part-transform capture not yet integrated',
    },
    null,
    2,
  ),
);
console.log('PASS morph part-frame analytic samples: ' + output);
