import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rebaseAnimationLayerRootMotion, consumeAnimationLayerRootMotion } from '../studio/animation/animation-layer-root-motion.ts';
import { sampleAnimationLayerInstance } from '../studio/animation/animation-layer-instance-sampling.ts';
import { animationPoseMatrix, multiplyAnimationMatrices } from '../studio/engine-math/animation-math.ts';
import type { AnimationRootMotionDelta } from '../studio/animation/animation-root-motion.ts';
import type { AnimationMatrix } from '../studio/contracts/animation-bindings.ts';
const f = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const actor: AnimationRootMotionDelta = {
  translation: [7, -2, 4],
  rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
};
const matrix = (d: AnimationRootMotionDelta) =>
  animationPoseMatrix({ ...d, scale: [1, 1, 1] });
const near = (a: AnimationMatrix, b: AnimationMatrix) =>
  a.forEach((v, i) => assert(Math.abs(v - b[i]) < 1e-8));
const cases = [];
for (const input of f.cases)
  for (const tick of [0, 3, 11, 35]) {
    const state = { ...input.state, tick },
      source = f.source,
      stack = input.stack;
    const before = JSON.stringify({ source, stack, state, actor });
    const enabled = rebaseAnimationLayerRootMotion(
      source,
      stack,
      state,
      f.target,
      actor,
      true,
    );
    const disabled = rebaseAnimationLayerRootMotion(
      source,
      stack,
      state,
      f.target,
      enabled,
      false,
    );
    near(matrix(actor), matrix(disabled));
    const raw = sampleAnimationLayerInstance(source, stack, state).poses;
    const extracted = consumeAnimationLayerRootMotion(
      source,
      stack,
      state,
      f.target,
      enabled,
      tick,
    ).sample.poses;
    const a = multiplyAnimationMatrices(
      matrix(actor),
      animationPoseMatrix(raw.find((p) => p.id === f.target.id)!.pose),
    );
    const b = multiplyAnimationMatrices(
      matrix(enabled),
      animationPoseMatrix(extracted.find((p) => p.id === f.target.id)!.pose),
    );
    near(a, b);
    const child = animationPoseMatrix(
      raw.find((p) => p.id === 'node:child')!.pose,
    );
    near(
      multiplyAnimationMatrices(a, child),
      multiplyAnimationMatrices(b, child),
    );
    assert.equal(JSON.stringify({ source, stack, state, actor }), before);
    cases.push({
      source,
      stack,
      state,
      target: f.target,
      actor,
      enabled,
      disabled,
    });
  }
const output = mkdtempSync(resolve('artifacts/p49-layer-root-rebase-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ status: 'PASS', cases }, null, 2),
);
console.log(
  'PASS 20 layer root toggle checkpoints: blend/mask/additive world-pose invariance, rotated actor, loops and roundtrip: ' +
    output,
);
