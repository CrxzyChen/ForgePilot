import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { animationPoseMatrix, multiplyAnimationMatrices } from '../studio/engine-math/animation-math.ts';
import { consumeAnimationMachineRootMotion, rebaseAnimationMachineRootMotion, type AnimationRootMotionDelta } from '../studio/animation/animation-root-motion.ts';
import { sampleAnimationMachine } from '../studio/animation/animation-state-machine.ts';
import { type AnimationMachineState } from '../studio/contracts/animation-bindings.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import type { AnimationMatrix } from '../studio/contracts/animation-bindings.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const actor: AnimationRootMotionDelta = {
  translation: [7, 2, -3],
  rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
};
const matrix = (value: AnimationRootMotionDelta) =>
  animationPoseMatrix({ ...value, scale: [1, 1, 1] });
const near = (a: AnimationMatrix, b: AnimationMatrix) =>
  a.forEach((v, i) => assert(Math.abs(v - b[i]) < 1e-8));
const cases = [];
for (const rotated of [false, true]) {
  const source: AnimationSource = structuredClone(fixture.source);
  if (rotated) {
    source.nodes[0].pose.rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
    for (const [index, clip] of source.clips.entries())
      clip.tracks.push({
        id: 'track:rotation-' + index,
        target: fixture.target,
        path: 'rotation',
        interpolation: 'LINEAR',
        keys: [
          { id: 'key:rotation-start-' + index, tick: 0, value: [0, 0, 0, 1] },
          {
            id: 'key:rotation-end-' + index,
            tick: 10,
            value: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
          },
        ],
      });
  }
  for (const input of fixture.cases) {
    const state: AnimationMachineState = input.state;
    const before = JSON.stringify({ source, state, actor });
    const enabled = rebaseAnimationMachineRootMotion(
      source,
      state,
      fixture.target,
      actor,
      true,
    );
    const disabled = rebaseAnimationMachineRootMotion(
      source,
      state,
      fixture.target,
      enabled,
      false,
    );
    near(matrix(actor), matrix(disabled));
    const raw = sampleAnimationMachine(source, state);
    const extracted = consumeAnimationMachineRootMotion(
      source,
      state,
      fixture.target,
      enabled,
      state.tick,
    );
    const root = (poses: typeof raw) =>
      poses.find((p) => p.id === fixture.target.id)!.pose;
    const rawWorld = multiplyAnimationMatrices(
      matrix(actor),
      animationPoseMatrix(root(raw)),
    );
    const extractedWorld = multiplyAnimationMatrices(
      matrix(enabled),
      animationPoseMatrix(root(extracted.sample.poses)),
    );
    near(rawWorld, extractedWorld);
    const child = raw.find((p) => p.id === 'node:child')!.pose;
    near(
      multiplyAnimationMatrices(rawWorld, animationPoseMatrix(child)),
      multiplyAnimationMatrices(extractedWorld, animationPoseMatrix(child)),
    );
    assert.equal(JSON.stringify({ source, state, actor }), before);
    cases.push({
      source,
      state,
      target: fixture.target,
      actor,
      enabled,
      disabled,
    });
  }
}
const output = mkdtempSync(resolve('artifacts/p49-machine-root-rebase-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ status: 'PASS', cases }, null, 2),
);
console.log(
  'PASS machine extraction toggle: 30 checkpoints, fade, clip offsets, rotated actor/rest root, child world pose and roundtrip: ' +
    output,
);
