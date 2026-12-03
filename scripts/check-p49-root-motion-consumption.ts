import assert from 'node:assert/strict';
import { animationPoseMatrix, multiplyAnimationMatrices } from '../studio/engine-math/animation-math.ts';
import type { AnimationMatrix } from '../studio/contracts/animation-bindings.ts';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { consumeAnimationRootMotion, rebaseAnimationRootMotion, type AnimationRootMotionDelta } from '../studio/animation/animation-root-motion.ts';
import { sampleAnimationInstance } from '../studio/animation/animation-instance-sampling.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import type { AnimationInstance } from '../studio/contracts/animation-bindings.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const source = fixture.source as AnimationSource,
  state = fixture.cases[0].state as AnimationInstance,
  target = fixture.target;
const actor: AnimationRootMotionDelta = {
  translation: [7, 2, -3],
  rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
};
class Matrix4 {
  elements: AnimationMatrix;
  constructor(elements: AnimationMatrix) {
    this.elements = elements;
  }
  multiply(other: Matrix4) {
    this.elements = multiplyAnimationMatrices(this.elements, other.elements);
    return this;
  }
}
const matrix = (p: AnimationRootMotionDelta) =>
  new Matrix4(animationPoseMatrix({ ...p, scale: [1, 1, 1] }));
const near = (a: Matrix4, b: Matrix4) =>
  a.elements.forEach((v, i) =>
    assert(
      Math.abs(v - b.elements[i]) < 1e-8,
      JSON.stringify({ a: a.elements, b: b.elements }),
    ),
  );
const before = JSON.stringify({ source, state, actor });
const evidence = [];
for (const rotated of [false, true]) {
  const input = structuredClone(source);
  if (rotated) {
    input.nodes[0].pose.rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
    const track = input.clips[0].tracks.find((t) => t.path === 'rotation')!;
    track.keys[0].value = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
    track.keys[1].value = [0, 0, 1, 0];
  }
  // Before the first loop, extraction must preserve the original world pose.
  for (const tick of [0, 1, 5, 9, 10, 40, 61, 135]) {
    const result = consumeAnimationRootMotion(
      input,
      state,
      target,
      actor,
      0,
      tick,
    );
    const original = sampleAnimationInstance(input, state, tick).poses[0].pose;
    if (tick < 10)
      near(
        matrix(result.actor).multiply(matrix(result.sample.poses[0].pose)),
        matrix(actor).multiply(matrix(original)),
      );
    evidence.push({
      source: input,
      state,
      target,
      initialActor: actor,
      rotated,
      tick,
      actor: result.actor,
      root: result.sample.poses[0].pose,
    });
  }
  for (const positionTick of [5, 15, 35, 105]) {
    const playback = { ...state, positionTick };
    const enabled = rebaseAnimationRootMotion(
      input,
      playback,
      target,
      actor,
      0,
      true,
    );
    const extracted = consumeAnimationRootMotion(
      input,
      playback,
      target,
      enabled,
      0,
      0,
    );
    const original = sampleAnimationInstance(input, playback, 0).poses[0].pose;
    near(
      matrix(extracted.actor).multiply(matrix(extracted.sample.poses[0].pose)),
      matrix(actor).multiply(matrix(original)),
    );
    near(
      matrix(
        rebaseAnimationRootMotion(input, playback, target, enabled, 0, false),
      ),
      matrix(actor),
    );
  }
  let current = structuredClone(actor);
  for (let tick = 0; tick < 135; tick++)
    current = consumeAnimationRootMotion(
      input,
      state,
      target,
      current,
      tick,
      tick + 1,
    ).actor;
  const full = consumeAnimationRootMotion(input, state, target, actor, 0, 135);
  near(matrix(current), matrix(full.actor));
  const first = consumeAnimationRootMotion(input, state, target, actor, 0, 61);
  const restored = consumeAnimationRootMotion(
    input,
    JSON.parse(JSON.stringify(state)),
    target,
    JSON.parse(JSON.stringify(first.actor)),
    61,
    135,
  );
  near(matrix(restored.actor), matrix(full.actor));
  near(
    matrix(
      consumeAnimationRootMotion(input, state, target, actor, 0, 40).actor,
    ),
    matrix(actor),
  );
  near(
    matrix(
      consumeAnimationRootMotion(
        input,
        { ...state, playing: false },
        target,
        actor,
        0,
        40,
      ).actor,
    ),
    matrix(actor),
  );
  assert.deepEqual(
    full.sample.poses[0].pose.translation,
    input.clips[0].tracks[0].keys[0].value,
  );
}
assert.equal(JSON.stringify({ source, state, actor }), before);
const root = mkdtempSync(resolve('artifacts/p49-root-motion-consumption-'));
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify({ status: 'PASS', evidence }, null, 2),
);
console.log(
  'PASS rigid actor consumption, initial-frame conjugation, extracted world pose, loop and restore: ' +
    root,
);
