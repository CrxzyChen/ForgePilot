import assert from 'node:assert/strict';
import { solveTwoBonePositions, type TwoBoneIkInput } from '../studio/animation/animation-two-bone-ik.ts';
const input: TwoBoneIkInput = {
  root: [0, 0, 0],
  joint: [1, 0, 0],
  tip: [2, 0, 0],
  target: [1, 1, 0],
  pole: [0, 1, 0],
  minBend: 0,
  maxBend: Math.PI,
};
const near = (a: number, b: number) =>
  assert(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const distance = (a: number[], b: number[]) =>
  Math.hypot(...a.map((v, i) => v - b[i]));
const result = solveTwoBonePositions(input);
near(distance(result.joint, [0, 1, 0]), 0);
near(distance(result.tip, input.target), 0);
near(result.bend, Math.PI / 2);
assert(result.reached);
assert.deepEqual(
  result,
  solveTwoBonePositions(JSON.parse(JSON.stringify(input))),
);
for (const target of [
  [5, 0, 0],
  [0, 0, 0],
  [-1, 1, 0],
  [0, 0, 1],
  [1e-12, 0, 0],
] as [number, number, number][]) {
  const r = solveTwoBonePositions({ ...input, target });
  near(distance(r.joint, input.root), 1);
  near(distance(r.tip, r.joint), 1);
  assert([...r.tip, ...r.joint, r.bend].every(Number.isFinite));
}
const far = solveTwoBonePositions({ ...input, target: [5, 0, 0] });
near(far.residual, 3);
assert(far.clamped && !far.reached);
const limited = solveTwoBonePositions({ ...input, maxBend: Math.PI / 3 });
near(limited.bend, Math.PI / 3);
assert(!limited.reached);
const minimum = solveTwoBonePositions({
  ...input,
  target: [5, 0, 0],
  minBend: Math.PI / 2,
});
near(minimum.bend, Math.PI / 2);
const unequal = solveTwoBonePositions({
  ...input,
  tip: [3, 0, 0],
  target: [0, 0, 0],
});
near(distance(unequal.joint, input.root), 1);
near(distance(unequal.joint, unequal.tip), 2);
near(unequal.residual, 1);
const flipped = solveTwoBonePositions({ ...input, pole: [1, 0, 0] });
near(distance(flipped.joint, [1, 0, 0]), 0);
const collinear = solveTwoBonePositions({ ...input, pole: [2, 2, 0] });
assert(collinear.planeFallback);
const offset: [number, number, number] = [3, -4, 5];
const move = (p: [number, number, number]) =>
  p.map((v, i) => v + offset[i]) as [number, number, number];
const translated = solveTwoBonePositions({
  ...input,
  root: move(input.root),
  joint: move(input.joint),
  tip: move(input.tip),
  target: move(input.target),
  pole: move(input.pole),
});
near(distance(translated.tip, move(result.tip)), 0);
near(distance(translated.joint, move(result.joint)), 0);
for (const bad of [
  { maxBend: -1 },
  { minBend: 2, maxBend: 1 },
  { joint: [0, 0, 0] },
  { target: [NaN, 0, 0] },
  { pole: [Infinity, 0, 0] },
])
  assert.throws(() =>
    solveTwoBonePositions({ ...input, ...bad } as TwoBoneIkInput),
  );
assert.deepEqual(input.joint, [1, 0, 0]);
console.log(
  'PASS analytic two-bone IK: reach, length preservation, hinge limits, pole plane, degeneracies and replay',
);
