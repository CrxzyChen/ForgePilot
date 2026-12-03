import type { AnimationVector3 as Vec3 } from '../contracts/animation-bindings.ts';
export type TwoBoneIkInput = {
  root: Vec3;
  joint: Vec3;
  tip: Vec3;
  target: Vec3;
  pole: Vec3;
  /** Radians: zero is straight, PI is fully folded. */
  minBend: number;
  maxBend: number;
};
const sub = (a: Vec3, b: Vec3) => a.map((v, i) => v - b[i]) as Vec3;
const add = (a: Vec3, b: Vec3) => a.map((v, i) => v + b[i]) as Vec3;
const scale = (a: Vec3, k: number) => a.map((v) => v * k) as Vec3;
const dot = (a: Vec3, b: Vec3) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const length = (a: Vec3) => Math.hypot(...a);
const unit = (a: Vec3) => scale(a, 1 / length(a));
/** Analytic, stretch-free solve in skeleton space. No state, time, or renderer dependency. */
export function solveTwoBonePositions(input: TwoBoneIkInput) {
  const { root, joint, tip, target, pole, minBend, maxBend } = input;
  if (
    [root, joint, tip, target, pole].some(
      (p) => p.length !== 3 || p.some((v) => !Number.isFinite(v)),
    ) ||
    !Number.isFinite(minBend) ||
    !Number.isFinite(maxBend) ||
    minBend < 0 ||
    maxBend > Math.PI ||
    minBend > maxBend
  )
    throw Error('ANIMATION_IK_ARGUMENT: invalid positions or bend limits');
  const first = sub(joint, root),
    second = sub(tip, joint);
  const a = length(first),
    b = length(second),
    size = a + b;
  if (
    !Number.isFinite(size * size) ||
    Math.min(a, b) <= size * 1e-10 ||
    size === 0
  )
    throw Error('ANIMATION_IK_CHAIN: zero or ill-conditioned segment length');
  const toTarget = sub(target, root),
    requestedDistance = length(toTarget);
  if (!Number.isFinite(requestedDistance))
    throw Error('ANIMATION_IK_ARGUMENT: target distance overflow');
  const epsilon = size * 1e-10;
  const initialTip = sub(tip, root);
  const direction =
    requestedDistance > epsilon
      ? unit(toTarget)
      : unit(length(initialTip) > epsilon ? initialTip : first);
  const perpendicular = (v: Vec3) =>
    sub(v, scale(direction, dot(v, direction)));
  let plane = perpendicular(sub(pole, root)),
    planeFallback = false;
  if (length(plane) <= epsilon) {
    planeFallback = true;
    plane = perpendicular(first);
    if (length(plane) <= epsilon) {
      const axis = [0, 1, 2].sort(
        (i, j) => Math.abs(direction[i]) - Math.abs(direction[j]) || i - j,
      )[0];
      plane = perpendicular([
        axis === 0 ? 1 : 0,
        axis === 1 ? 1 : 0,
        axis === 2 ? 1 : 0,
      ]);
    }
  }
  const normal = unit(plane);
  const distanceForBend = (angle: number) =>
    Math.sqrt(Math.max(0, (a - b) ** 2 + 4 * a * b * Math.cos(angle / 2) ** 2));
  const minimum = distanceForBend(maxBend),
    maximum = distanceForBend(minBend);
  const distance = Math.max(minimum, Math.min(maximum, requestedDistance));
  let solvedJoint: Vec3;
  if (distance <= epsilon) solvedJoint = add(root, scale(normal, a));
  else {
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    const height = Math.sqrt(Math.max(0, a * a - along * along));
    solvedJoint = add(
      root,
      add(scale(direction, along), scale(normal, height)),
    );
  }
  const solvedTip = add(root, scale(direction, distance));
  const residual = length(sub(solvedTip, target));
  if ([...solvedJoint, ...solvedTip, residual].some((v) => !Number.isFinite(v)))
    throw Error('ANIMATION_IK_ARGUMENT: solve overflow');
  const bend = Math.acos(
    Math.max(
      -1,
      Math.min(1, (distance * distance - a * a - b * b) / (2 * a * b)),
    ),
  );
  return {
    joint: solvedJoint,
    tip: solvedTip,
    residual,
    bend,
    planeFallback,
    reached: residual <= epsilon,
    clamped: requestedDistance < minimum || requestedDistance > maximum,
  };
}
