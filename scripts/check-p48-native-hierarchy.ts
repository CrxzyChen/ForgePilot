import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationSourceTick } from '../studio/animation/animation-sampler.ts';
import { animationSkinPalette } from '../studio/animation/animation-skinning.ts';
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
const cases = [];
for (const mode of ['rest-pose', 'mesh-to-joint'] as const) {
  for (const reversed of [false, true]) {
    for (const tick of [0, 15, 30, 59.5, 60]) {
      const current = structuredClone(source);
      current.skins[0].bindingMode = mode;
      current.skins[0].bindMatrix[12] = 3;
      const sample = sampleAnimationSourceTick(
        current,
        current.clips[0].id,
        tick,
        false,
      );
      const bones = current.skeletons[0].bones;
      const poses = new Map(
        sample.poses
          .filter((p) => bones.some((b) => b.id === p.id))
          .map((p) => [p.id, p.pose]),
      );
      poses.get(bones[0].id)!.scale = [-1, 2, 0.5];
      // Accepted source round-off must be normalized in both derived TRS matrices.
      poses.get(bones[0].id)!.rotation = poses
        .get(bones[0].id)!
        .rotation.map((v) => v * 1.000001) as [number, number, number, number];
      if (reversed) bones.reverse();
      const skin = current.skins[0];
      cases.push({
        nodes: bones,
        poses: Object.fromEntries(poses),
        bindMatrix: skin.bindMatrix,
        bindings: skin.bindings,
        mode,
        expected: Object.fromEntries(
          animationSkinPalette(current, skin.id, poses),
        ),
      });
    }
  }
}
const root = mkdtempSync(resolve('artifacts/p48-native-hierarchy-'));
const fixture = resolve(root, 'palettes.json');
writeFileSync(fixture, JSON.stringify(cases));
const result = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_hierarchy::tests::matches_typescript_hierarchy',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_ANIMATION_HIERARCHY_FIXTURE: fixture },
  },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(
  `PASS ${cases.length} native/TS palettes: binding modes, hierarchy reorder, reflection/nonuniform scale and fixed ticks: ${fixture}`,
);
