import assert from 'node:assert/strict';
import { applyAnimationConstraintBinding } from '../studio/animation/animation-constraint-binding.ts';
import { parseAnimationConstraintBinding } from '../studio/resource-validation/animation-constraint-binding.ts';
import { type AnimationConstraintBinding } from '../studio/contracts/animation-bindings.ts';
import type { AnimationConstraintSet } from '../studio/animation/animation-constraints.ts';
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
      id: 'skeleton:arm',
      bones: [
        { id: 'bone:a', parentId: null, pose: pose(0) },
        { id: 'bone:b', parentId: 'bone:a', pose: pose(1) },
        { id: 'bone:c', parentId: 'bone:b', pose: pose(1) },
      ],
    },
  ],
};
const definition: AnimationConstraintSet = {
  schemaVersion: '1.0.0',
  id: 'constraint-set:arm',
  animationId: source.animationId,
  constraints: [
    {
      id: 'constraint:arm',
      kind: 'two-bone-ik',
      skeletonId: 'skeleton:arm',
      enabled: true,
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
const binding: AnimationConstraintBinding = {
  schemaVersion: '1.0.0',
  sourceHash: 'a'.repeat(64),
  constraintPath: 'animations/constraints/arm.constraints.json',
  constraintHash: 'b'.repeat(64),
  overrides: [],
};
const resource = {
  constraintPath: binding.constraintPath,
  sourceHash: binding.sourceHash,
  constraintHash: binding.constraintHash,
  definition,
};
const original = JSON.stringify(resource);
const overridden = {
  ...binding,
  overrides: [
    {
      id: 'constraint:arm',
      target: [-1, 1, 0],
      pole: [0, 1, 0],
      weight: 1,
      enabled: true,
    },
  ],
};
const baseline = applyAnimationConstraintBinding(
  source,
  new Map(),
  resource,
  binding,
);
const alternate = applyAnimationConstraintBinding(
  source,
  new Map(),
  resource,
  overridden,
);
assert(
  baseline.reports[0].residual < 1e-8 && alternate.reports[0].residual < 1e-8,
);
assert(Math.abs(baseline.reports[0].actualTip[0] - 1) < 1e-8);
assert(Math.abs(alternate.reports[0].actualTip[0] + 1) < 1e-8);
assert.deepEqual(
  alternate,
  applyAnimationConstraintBinding(
    source,
    new Map(),
    resource,
    JSON.parse(JSON.stringify(overridden)),
  ),
);
assert.equal(JSON.stringify(resource), original);
const cloned = parseAnimationConstraintBinding(overridden);
cloned.overrides[0].target[0] = 8;
assert.equal(overridden.overrides[0].target[0], -1);
for (const invalid of [
  { ...binding, constraintPath: '../arm.constraints.json' },
  { ...binding, sourceHash: 'x' },
  { ...binding, extra: true },
  { ...binding, schemaVersion: '2.0.0' },
  {
    ...overridden,
    overrides: [overridden.overrides[0], overridden.overrides[0]],
  },
])
  assert.throws(() => parseAnimationConstraintBinding(invalid));
assert.throws(() =>
  applyAnimationConstraintBinding(
    source,
    new Map(),
    { ...resource, sourceHash: 'c'.repeat(64) },
    binding,
  ),
);
assert.throws(() =>
  applyAnimationConstraintBinding(source, new Map(), resource, {
    ...overridden,
    overrides: [{ ...overridden.overrides[0], id: 'constraint:missing' }],
  }),
);
console.log(
  'PASS IK instance binding: isolated dynamic targets, strict paths, revision guards, duplicates and replay',
);
