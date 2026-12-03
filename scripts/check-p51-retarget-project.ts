import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { loadProjectAnimationBinding } from '../studio/animation/animation-project-runtime.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import type { AnimationRetargetBinding } from '../studio/contracts/animation-bindings.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-retarget-project-')),
  root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const targetText = readFileSync(join(root, base.sourcePath), 'utf8');
const target = parseAnimationSource(targetText),
  donor = structuredClone(target);
donor.animationId = 'animation:half-size-donor';
donor.skins = [];
for (const skeleton of donor.skeletons)
  for (const bone of skeleton.bones)
    bone.pose.translation = bone.pose.translation.map((v) => v * 0.5) as [
      number,
      number,
      number,
    ];
const donorPath = 'animations/retarget-donor.animation.json',
  profilePath = 'animations/retarget/project.retarget.json';
const donorText = JSON.stringify(donor);
parseAnimationSource(donorText);
const profile = {
  schemaVersion: '1.0.0',
  id: 'retarget:half-to-full',
  sourceAnimationId: donor.animationId,
  targetAnimationId: target.animationId,
  sourceSkeletonId: donor.skeletons[0].id,
  targetSkeletonId: target.skeletons[0].id,
  mapping: donor.skeletons[0].bones.map((b) => ({
    sourceBoneId: b.id,
    targetBoneId: b.id,
    translationScale: b.parentId === null ? 2 : 0,
  })),
};
const profileText = JSON.stringify(profile),
  hash = (text: string) => createHash('sha256').update(text).digest('hex');
mkdirSync(join(root, 'animations/retarget'), { recursive: true });
writeFileSync(join(root, donorPath), donorText);
writeFileSync(join(root, profilePath), profileText);
const binding: AnimationRetargetBinding = {
  schemaVersion: '1.4.0',
  descriptorPath: null,
  sourcePath: base.sourcePath,
  skinId: target.skins[0].id,
  retarget: {
    sourcePath: donorPath,
    sourceHash: hash(donorText),
    targetHash: hash(targetText),
    profilePath,
    profileHash: hash(profileText),
  },
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:retarget-project',
    animationId: donor.animationId,
    clipId: donor.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
};
const mesh = target.skins[0].meshResourceId;
const loaded = loadProjectAnimationBinding(root, binding, mesh);
const reference = loadProjectAnimationBinding(
  root,
  {
    schemaVersion: '1.3.0',
    descriptorPath: null,
    sourcePath: binding.sourcePath,
    skinId: binding.skinId,
    state: { ...binding.state, animationId: target.animationId },
  },
  mesh,
);
const baseline = loaded.sample(0);
let changed = false;
for (const tick of [0, 5, 15, 30, 45, 60]) {
  const actual = loaded.sample(tick).skin,
    expected = reference.sample(tick).skin;
  assert.deepEqual(actual.vertexBytes, expected.vertexBytes);
  assert.equal(actual.paletteBytes.length, expected.paletteBytes.length);
  const a = new DataView(
      actual.paletteBytes.buffer,
      actual.paletteBytes.byteOffset,
    ),
    b = new DataView(
      expected.paletteBytes.buffer,
      expected.paletteBytes.byteOffset,
    );
  for (let i = 0; i < actual.paletteBytes.length; i += 4)
    assert(Math.abs(a.getFloat32(i, true) - b.getFloat32(i, true)) < 1e-5);
  if (Buffer.compare(actual.paletteBytes, baseline.skin.paletteBytes) !== 0)
    changed = true;
}
assert(changed, 'retarget palette must animate');
const reopened = loadProjectAnimationBinding(
  root,
  JSON.parse(JSON.stringify(binding)),
  mesh,
);
assert.deepEqual(reopened.sample(15), loaded.sample(15));
assert.equal(reopened.revision, loaded.revision);
assert(loaded.guards.some((g) => g.path === donorPath));
assert(loaded.guards.some((g) => g.path === profilePath));
loaded.assertCurrent();
writeFileSync(join(root, donorPath), donorText + '\n');
assert.throws(() => loaded.assertCurrent(), /STALE/);
assert.throws(() => loadProjectAnimationBinding(root, binding, mesh), /STALE/);
writeFileSync(join(root, donorPath), donorText);
loaded.assertCurrent();
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'passed',
      root,
      binding,
      mesh,
      guards: loaded.guards,
      revision: loaded.revision,
      sourcePath: base.sourcePath,
      base: process.argv[2],
      ticks: [0, 5, 15, 30, 45, 60],
      tolerance: 1e-5,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  'PASS project retarget target geometry/palettes, revision closure, reopen and stale donor rejection: ' +
    evidence,
);
