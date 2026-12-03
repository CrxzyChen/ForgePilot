import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { retargetAnimationPose } from '../studio/animation/animation-retarget.ts';
import { animationWorldMatrices } from '../studio/engine-math/animation-math.ts';
import type { AnimationPose, AnimationSkeleton } from '../studio/contracts/animation-source.ts';
const pose = (y = 0): AnimationPose => ({
  translation: [0, y, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});
const cases: object[] = [];
for (const scale of [0.5, 1, 2])
  for (const axes of [0, Math.PI / 2])
    for (const ratio of [0, 1, 2.5])
      for (const tick of [0, 7, 15, 30]) {
        const source: AnimationSkeleton = {
          id: 'skeleton:source',
          bones: [
            { id: 'bone:root', parentId: null, pose: pose() },
            { id: 'bone:arm', parentId: 'bone:root', pose: pose(1) },
            { id: 'bone:tip', parentId: 'bone:arm', pose: pose(1) },
          ],
        };
        const target: AnimationSkeleton = {
          id: 'skeleton:target',
          bones: [
            { id: 'bone:hips', parentId: null, pose: pose() },
            { id: 'bone:upper', parentId: 'bone:hips', pose: pose(2) },
            { id: 'bone:hand', parentId: 'bone:upper', pose: pose(3) },
            { id: 'bone:attachment', parentId: 'bone:hand', pose: pose(0.25) },
          ],
        };
        source.bones[0].pose.scale = [scale, scale, scale];
        source.bones[0].pose.rotation = [
          0,
          0,
          Math.sin(axes / 2),
          Math.cos(axes / 2),
        ];
        target.bones[0].pose.rotation = [
          0,
          Math.sin(axes / 2),
          0,
          Math.cos(axes / 2),
        ];
        const mapping = source.bones.map((b, i) => ({
          sourceBoneId: b.id,
          targetBoneId: target.bones[i].id,
          translationScale: i === 0 ? ratio : 0.25,
        }));
        const sampled = new Map(
          source.bones.map((b) => [b.id, structuredClone(b.pose)]),
        );
        sampled.get('bone:root')!.translation = [tick / 30, 0, 0];
        sampled.get('bone:arm')!.translation = [tick / 60, 1, 0];
        sampled.get('bone:arm')!.rotation = [
          Math.sin(tick / 60),
          0,
          0,
          Math.cos(tick / 60),
        ];
        // Shared pose maps may include bones from another skeleton.
        sampled.set('bone:unrelated', pose(9));
        const expected = retargetAnimationPose(
          source,
          target,
          sampled,
          mapping,
        );
        const c = {
          source: source.bones,
          target: target.bones,
          sampled: Object.fromEntries(sampled),
          mapping,
          poses: Object.fromEntries(expected.poses),
          world: Object.fromEntries(
            animationWorldMatrices(target.bones, expected.poses),
          ),
        };
        cases.push(c);
        if (tick === 0 && scale === 1 && axes === 0 && ratio === 0) {
          cases.push({
            ...c,
            source: [...source.bones].reverse(),
            target: [...target.bones].reverse(),
            mapping: [...mapping].reverse(),
          });
          for (const kind of [
            'cycle',
            'missing',
            'duplicate-map',
            'scale',
            'animated-scale',
          ]) {
            const invalid = structuredClone(c);
            if (kind === 'cycle') invalid.target[0].parentId = 'bone:hand';
            if (kind === 'missing')
              invalid.mapping[0].targetBoneId = 'bone:missing';
            if (kind === 'duplicate-map')
              invalid.mapping.push(invalid.mapping[0]);
            if (kind === 'scale') invalid.target[0].pose.scale = [1, 2, 1];
            if (kind === 'animated-scale')
              invalid.sampled['bone:arm'].scale = [2, 2, 2];
            assert.throws(() =>
              retargetAnimationPose(
                { ...source, bones: invalid.source },
                { ...target, bones: invalid.target },
                new Map(Object.entries(invalid.sampled)),
                invalid.mapping,
              ),
            );
            cases.push({ ...invalid, reject: true });
          }
        }
      }
const output = mkdtempSync(resolve('artifacts/p51-native-retarget-'));
const fixture = join(output, 'fixture.json');
writeFileSync(fixture, JSON.stringify(cases));
console.log(`Checking ${cases.length} native/shared retarget cases.`);
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_retarget::tests::shared_parity',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_RETARGET_FIXTURE: fixture },
  },
);
writeFileSync(join(output, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status: 'passed', cases: cases.length, tolerance: 1e-8, fixture },
    null,
    2,
  ) + '\n',
);
console.log('PASS native/shared retarget parity: ' + output);
