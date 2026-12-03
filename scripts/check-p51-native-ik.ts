import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { solveTwoBonePositions, type TwoBoneIkInput } from '../studio/animation/animation-two-bone-ik.ts';
import { solveTwoBonePose, type TwoBoneIkConstraint } from '../studio/animation/animation-ik-pose.ts';
import { animationWorldMatrices } from '../studio/engine-math/animation-math.ts';
import type { AnimationPose, AnimationSkeleton } from '../studio/contracts/animation-source.ts';
import type { AnimationVector3 } from '../studio/contracts/animation-bindings.ts';
const output = mkdtempSync(resolve('artifacts/p51-native-ik-'));
const geometry = [];
for (const x of [-3, 0, 1])
  for (const y of [-1, 0, 1])
    for (const z of [0, 1])
      for (const unequal of [false, true]) {
        const input: TwoBoneIkInput = {
          root: [0, 0, 0],
          joint: [1, 0, 0],
          tip: [unequal ? 3 : 2, 0, 0],
          target: [x, y, z],
          pole: [0, 1, 0],
          minBend: 0,
          maxBend: Math.PI,
        };
        geometry.push({ input, expected: solveTwoBonePositions(input) });
      }
for (const minBend of [0, Math.PI / 3])
  for (const maxBend of [Math.PI / 2, Math.PI]) {
    const input: TwoBoneIkInput = {
      root: [0, 0, 0],
      joint: [1, 0, 0],
      tip: [2, 0, 0],
      target: [1, 1, 0],
      pole: [2, 2, 0],
      minBend,
      maxBend,
    };
    geometry.push({ input, expected: solveTwoBonePositions(input) });
  }
const pose = (x: number): AnimationPose => ({
  translation: [x, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});
const poses = [];
for (const scale of [1, 2])
  for (const angle of [0, Math.PI / 2])
    for (const weight of [0, 0.5, 1])
      for (const target of [
        [1, 1, 0],
        [-1, 0, 0],
        [0, 0, 0],
        [0, 1, 1],
      ] as AnimationVector3[]) {
        const parent = pose(0);
        parent.rotation = [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
        parent.scale = [scale, scale, scale];
        const skeleton: AnimationSkeleton = {
          id: 'skeleton:ik',
          bones: [
            { id: 'bone:parent', parentId: null, pose: parent },
            { id: 'bone:root', parentId: 'bone:parent', pose: pose(0) },
            { id: 'bone:joint', parentId: 'bone:root', pose: pose(1) },
            { id: 'bone:tip', parentId: 'bone:joint', pose: pose(1) },
          ],
        };
        const constraint: TwoBoneIkConstraint = {
          rootBoneId: 'bone:root',
          jointBoneId: 'bone:joint',
          tipBoneId: 'bone:tip',
          target,
          pole: [0, 1, 0],
          minBend: 0,
          maxBend: Math.PI,
          weight,
        };
        const result = solveTwoBonePose(skeleton, new Map(), constraint);
        poses.push({
          bones: skeleton.bones,
          sampled: {},
          constraint,
          world: Object.fromEntries(
            animationWorldMatrices(skeleton.bones, result.poses),
          ),
        });
      }
const fixture = join(output, 'fixture.json');
writeFileSync(fixture, JSON.stringify({ geometry, poses }));
console.log(
  'Checking native/shared IK parity: ' +
    geometry.length +
    ' geometric and ' +
    poses.length +
    ' pose cases.',
);
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_ik::tests::shared_parity',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_IK_FIXTURE: fixture },
  },
);
writeFileSync(join(output, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      geometry: geometry.length,
      poses: poses.length,
      tolerance: 1e-8,
      fixture,
    },
    null,
    2,
  ),
);
console.log(
  'PASS native/shared two-bone geometry and local pose parity: ' + output,
);
