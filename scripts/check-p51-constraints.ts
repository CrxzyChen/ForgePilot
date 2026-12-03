import assert from 'node:assert/strict';
import { parseAnimationConstraints } from '../studio/animation/animation-constraints-parser.ts';
import { applyAnimationConstraints, type AnimationConstraintSet } from '../studio/animation/animation-constraints.ts';
import type { AnimationPose, AnimationSource } from '../studio/contracts/animation-source.ts';
const pose = (x: number): AnimationPose => ({
  translation: [x, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});
const source: AnimationSource = {
  schemaVersion: '1.1.0',
  animationId: 'animation:ik',
  ticksPerSecond: 60,
  nodes: [],
  skins: [],
  clips: [],
  skeletons: [
    {
      id: 'skeleton:ik',
      bones: [
        { id: 'bone:a', parentId: null, pose: pose(0) },
        { id: 'bone:b', parentId: 'bone:a', pose: pose(1) },
        { id: 'bone:c', parentId: 'bone:b', pose: pose(1) },
      ],
    },
  ],
};
const set: AnimationConstraintSet = {
  schemaVersion: '1.0.0',
  id: 'constraint-set:arm',
  animationId: source.animationId,
  constraints: [
    {
      id: 'constraint:reach',
      kind: 'two-bone-ik',
      enabled: true,
      skeletonId: 'skeleton:ik',
      rootBoneId: 'bone:a',
      jointBoneId: 'bone:b',
      tipBoneId: 'bone:c',
      target: [1, 1, 0],
      pole: [0, 1, 0],
      minBend: 0,
      maxBend: Math.PI,
      weight: 1,
    },
  ],
};
const parse = (value: unknown) =>
  parseAnimationConstraints(JSON.stringify(value), source);
const accepted = parse(set),
  result = applyAnimationConstraints(source, new Map(), accepted);
assert(result.reports[0].residual < 1e-8);
assert.deepEqual(
  result,
  applyAnimationConstraints(source, new Map(), parse(accepted)),
);
const second = {
  ...set.constraints[0],
  id: 'constraint:second',
  target: [-1, 1, 0] as [number, number, number],
};
const sequence = applyAnimationConstraints(
  source,
  new Map(),
  parse({ ...set, constraints: [set.constraints[0], second] }),
);
assert(sequence.reports[1].residual < 1e-8);
assert(Math.abs(sequence.reports[1].actualTip[0] + 1) < 1e-8);
assert.equal(
  applyAnimationConstraints(
    source,
    new Map(),
    parse({ ...set, constraints: [{ ...set.constraints[0], enabled: false }] }),
  ).poses.size,
  0,
);
for (const invalid of [
  { ...set, schemaVersion: '2.0.0' },
  { ...set, animationId: 'animation:other' },
  { ...set, extra: true },
  { ...set, constraints: [set.constraints[0], set.constraints[0]] },
  {
    ...set,
    constraints: Array.from({ length: 129 }, (_, i) => ({
      ...set.constraints[0],
      id: 'constraint:' + i,
    })),
  },
])
  assert.throws(() => parse(invalid));
for (const invalid of [
  { kind: 'unknown' },
  { minBend: 2, maxBend: 1 },
  { tipBoneId: 'bone:missing', enabled: false },
  { weight: 2 },
  { target: [0, 0] },
  { skeletonId: 'skeleton:missing' },
])
  assert.throws(() =>
    parse({ ...set, constraints: [{ ...set.constraints[0], ...invalid }] }),
  );
assert.throws(() =>
  parseAnimationConstraints(' '.repeat(256 * 1024 + 1), source),
);
console.log(
  'PASS versioned IK resource: shape, references, ordered execution, disabled validation, budget and replay',
);
