import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationClip, sampleAnimationTrack } from '../studio/animation/animation-sampler.ts';
import { AnimationSourceError, type AnimationSource } from '../studio/contracts/animation-source.ts';

const fixture = await readFile(
  'tests/fixtures/animation/analytic-chain.animation.json',
  'utf8',
);
const source = parseAnimationSource(fixture);
const original = JSON.stringify(source);
const sample = (tick: number, frequency = 60, loop = false) =>
  sampleAnimationClip(source, 'clip:exercise', tick, frequency, loop);
const near = (actual: number[], expected: number[]) =>
  actual.forEach((value, i) =>
    assert.ok(
      Math.abs(value - expected[i]) < 1e-10,
      `${actual.join(',')} != ${expected.join(',')}`,
    ),
  );
const middle = sample(30);
near(
  middle.poses.find((p) => p.id === 'bone:root')!.pose.translation,
  [1, 0, 0],
);
near(middle.poses.find((p) => p.id === 'bone:arm')!.pose.rotation, [
  0,
  0,
  Math.SQRT1_2,
  Math.SQRT1_2,
]);
near(
  middle.poses.find((p) => p.id === 'node:marker')!.pose.translation,
  [0.5, 0, 0],
);
near(middle.poses.find((p) => p.id === 'node:marker')!.pose.scale, [1, 1, 1]);
near(
  sample(60).poses.find((p) => p.id === 'node:marker')!.pose.scale,
  [2, 2, 2],
);
assert.deepEqual(sample(30), sample(15, 30));
assert.deepEqual(sample(600), sample(60));
assert.deepEqual(sample(600, 60, true), sample(0, 60, true));
assert.deepEqual(sample(630, 60, true), sample(30, 60, true));
assert.equal(JSON.stringify(source), original);
assert.throws(() => sample(-1), RangeError);
assert.throws(() => sample(0.5), RangeError);
assert.throws(() => sample(Number.MAX_SAFE_INTEGER), RangeError);
assert.throws(() => sample(0, 0), RangeError);
const rotation = structuredClone(source.clips[0].tracks[1]);
rotation.keys[1].value = [0, 0, 0, -1];
near(sampleAnimationTrack(rotation, 30), [0, 0, 0, 1]);
rotation.interpolation = 'CUBICSPLINE';
rotation.keys.forEach((key) => {
  key.inTangent = [0, 0, 0, 0];
  key.outTangent = [0, 0, 0, 0];
});
assert.throws(() => sampleAnimationTrack(rotation, 30), AnimationSourceError);

const invalid: {
  name: string;
  code: string;
  mutate: (value: AnimationSource) => void;
}[] = [
  {
    name: 'version',
    code: 'ANIMATION_SHAPE',
    mutate: (v) => Reflect.set(v, 'schemaVersion', '2.0.0'),
  },
  {
    name: 'unknown-field',
    code: 'ANIMATION_SHAPE',
    mutate: (v) => Reflect.set(v, 'unsafeHandle', 7),
  },
  {
    name: 'cycle',
    code: 'ANIMATION_CYCLE',
    mutate: (v) => {
      v.skeletons[0].bones[0].parentId = 'bone:arm';
    },
  },
  {
    name: 'missing-parent',
    code: 'ANIMATION_REFERENCE',
    mutate: (v) => {
      v.nodes[0].parentId = 'node:missing';
    },
  },
  {
    name: 'duplicate-id',
    code: 'ANIMATION_DUPLICATE_ID',
    mutate: (v) => {
      v.nodes.push(structuredClone(v.nodes[0]));
    },
  },
  {
    name: 'nonunit-quaternion',
    code: 'ANIMATION_QUATERNION',
    mutate: (v) => {
      v.nodes[0].pose.rotation = [0, 0, 0, 2];
    },
  },
  {
    name: 'singular-scale',
    code: 'ANIMATION_SCALE',
    mutate: (v) => {
      v.nodes[0].pose.scale[0] = 0;
    },
  },
  {
    name: 'weight-sum',
    code: 'ANIMATION_WEIGHT_SUM',
    mutate: (v) => {
      v.skins[0].vertices[0].influences[0].weight = 0.5;
    },
  },
  {
    name: 'missing-binding',
    code: 'ANIMATION_REFERENCE',
    mutate: (v) => {
      v.skins[0].bindings.pop();
    },
  },
  {
    name: 'duplicate-weight',
    code: 'ANIMATION_DUPLICATE_INFLUENCE',
    mutate: (v) => {
      v.skins[0].vertices[0].influences[1].boneId = 'bone:root';
    },
  },
  {
    name: 'key-order',
    code: 'ANIMATION_KEY_TIME',
    mutate: (v) => {
      v.clips[0].tracks[0].keys[1].tick = 0;
    },
  },
  {
    name: 'key-duration',
    code: 'ANIMATION_KEY_TIME',
    mutate: (v) => {
      v.clips[0].tracks[0].keys[1].tick = 61;
    },
  },
  {
    name: 'key-width',
    code: 'ANIMATION_KEY_WIDTH',
    mutate: (v) => {
      v.clips[0].tracks[0].keys[1].value = [0, 0, 0, 1];
    },
  },
  {
    name: 'missing-tangent',
    code: 'ANIMATION_TANGENT',
    mutate: (v) => {
      delete v.clips[0].tracks[3].keys[0].inTangent;
    },
  },
  {
    name: 'wrong-target-kind',
    code: 'ANIMATION_REFERENCE',
    mutate: (v) => {
      v.clips[0].tracks[0].target.kind = 'node';
    },
  },
];
for (const test of invalid) {
  const value = structuredClone(source);
  test.mutate(value);
  assert.throws(
    () => parseAnimationSource(JSON.stringify(value)),
    (error) =>
      error instanceof AnimationSourceError &&
      error.diagnostics[0].code === test.code &&
      error.diagnostics[0].path.startsWith('/'),
    test.name,
  );
}
assert.throws(() => parseAnimationSource('{'), AnimationSourceError);
const directory = await mkdtemp(path.resolve('artifacts/p47-animation-'));
await writeFile(
  path.join(directory, 'reopened.animation.json'),
  JSON.stringify(source),
);
const reopened = parseAnimationSource(
  await readFile(path.join(directory, 'reopened.animation.json'), 'utf8'),
);
for (let tick = 0; tick <= 180; tick++)
  assert.deepEqual(
    sampleAnimationClip(reopened, 'clip:exercise', tick, 60, true),
    sample(tick, 60, true),
  );
const report = {
  status: 'PASS',
  scope:
    'P47 parser and local-pose sampler; no GPU, MCP, transaction or Player acceptance',
  invalidCases: invalid.map(({ name, code }) => ({ name, code })),
  reopenedSamples: 181,
  fixtureSha256: createHash('sha256').update(fixture).digest('hex'),
  node: process.version,
};
await writeFile(
  path.join(directory, 'report.json'),
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify({ ...report, evidence: directory }, null, 2));
