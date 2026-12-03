import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { sampleAnimationTrack } from '../studio/animation/animation-sampler.ts';
import type { AnimationTrack, AnimationQuaternion } from '../studio/contracts/animation-source.ts';
import type { AnimationVector3 } from '../studio/contracts/animation-bindings.ts';

const cases = [];
for (const path of ['translation', 'scale', 'rotation'] as const) {
  for (const interpolation of ['STEP', 'LINEAR', 'CUBICSPLINE'] as const) {
    for (const variant of [0, 1, 2]) {
      const values =
        path === 'rotation'
          ? [
              [0, 0, 0, 1],
              variant === 0
                ? [0, 0, 1, 0]
                : variant === 1
                  ? [0, 0, 0, -1]
                  : [0, 0, Math.sin(0.001), Math.cos(0.001)],
            ]
          : [
              [1, -2, 3],
              [7, 4, -1],
            ];
      const tangent =
        path === 'rotation' ? [0, 0.01, 0, 0] : [0.02, -0.03, 0.04];
      const track: AnimationTrack = {
        id: 'track:test',
        target: { kind: 'bone', id: 'bone:test' },
        path,
        interpolation,
        keys: values.map((value, i) => ({
          id: `key:k${i}`,
          tick: i * 60,
          value: value as AnimationVector3 | AnimationQuaternion,
          ...(interpolation === 'CUBICSPLINE'
            ? {
                inTangent: tangent as AnimationVector3 | AnimationQuaternion,
                outTangent: tangent as AnimationVector3 | AnimationQuaternion,
              }
            : {}),
        })),
      };
      // Antipodal cubic at midpoint is singular by the protocol; use matching hemisphere here.
      if (
        path === 'rotation' &&
        interpolation === 'CUBICSPLINE' &&
        variant === 1
      )
        track.keys[1].value = [0, 0, 0, 1];
      for (const tick of [-1, 0, 0.125, 15, 30, 59.9, 60, 80]) {
        cases.push({
          path,
          interpolation,
          keys: track.keys,
          tick,
          expected: sampleAnimationTrack(track, tick),
        });
      }
    }
  }
}
const root = mkdtempSync(resolve('artifacts/p48-native-sampling-'));
const fixture = resolve(root, 'tracks.json');
writeFileSync(fixture, JSON.stringify(cases));
const result = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_sampling::tests::matches_typescript_reference',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_ANIMATION_SAMPLE_FIXTURE: fixture },
  },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(
  `PASS ${cases.length} native/TS track samples (STEP/LINEAR/CUBICSPLINE, quaternion hemispheres and boundary/fractional ticks): ${fixture}`,
);
