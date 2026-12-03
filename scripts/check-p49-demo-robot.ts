import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { animationDemoRobotGlb } from './fixtures/animation-demo-robot-glb.ts';
import { planAnimationResourceCreate } from '../studio/animation/animation-resource-plan.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationSourceTick } from '../studio/animation/animation-sampler.ts';
const bytes = animationDemoRobotGlb();
assert.deepEqual(bytes, animationDemoRobotGlb());
const output = mkdtempSync(resolve('artifacts/p49-demo-robot-'));
writeFileSync(join(output, 'robot.glb'), bytes);
writeFileSync(
  join(output, 'ORIGIN.md'),
  '# R8 demo robot\nOriginal procedural fixture authored in scripts/fixtures/animation-demo-robot-glb.ts. No external assets. Rebuild deterministically with animationDemoRobotGlb(). Seven-bone rigid-weight robot; LowerWalk animates legs, UpperAim animates right arm. Not a continuous organic skin or finished art asset.\n',
);
const plan = planAnimationResourceCreate(
  {
    bytes,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    importId: 'import:r8-robot',
    animationId: 'animation:r8-robot',
    meshResourceId: 'mesh:r8-robot',
    modelId: 'model:r8-robot',
    name: 'R8 demo robot',
    ticksPerSecond: 60,
    missingNormals: 'generate-flat',
  },
  (path) =>
    path === 'assets/asset-manifest.json'
      ? Buffer.from(JSON.stringify({ schemaVersion: '1.0.0', assets: [] }))
      : null,
);
assert.equal(plan.status, 'prepared');
assert(plan.animationPath);
const file = plan.files.find((f) => f.path === plan.animationPath)!;
const source = parseAnimationSource(Buffer.from(file.after).toString('utf8'));
assert.equal(source.skeletons[0].bones.length, 7);
assert.equal(source.clips.length, 2);
const lower = source.clips.find(
    (c) => c.tracks.filter((t) => t.target.kind === 'bone').length === 2,
  )!,
  upper = source.clips.find(
    (c) => c.tracks.filter((t) => t.target.kind === 'bone').length === 1,
  )!;
assert(lower && upper);
const lowerIds = new Set(lower.tracks.map((t) => t.target.id)),
  upperIds = new Set(upper.tracks.map((t) => t.target.id));
assert([...lowerIds].every((id) => !upperIds.has(id)));
const a = sampleAnimationSourceTick(source, lower.id, 15, false),
  b = sampleAnimationSourceTick(source, upper.id, 30, false);
for (const bone of source.skeletons[0].bones) {
  const ap = a.poses.find((p) => p.id === bone.id)!.pose,
    bp = b.poses.find((p) => p.id === bone.id)!.pose;
  if (lowerIds.has(bone.id)) {
    assert.notDeepEqual(ap.rotation, bone.pose.rotation);
    assert.deepEqual(bp, bone.pose);
  } else if (upperIds.has(bone.id)) {
    assert.notDeepEqual(bp.rotation, bone.pose.rotation);
    assert.deepEqual(ap, bone.pose);
  } else {
    assert.deepEqual(ap, bone.pose);
    assert.deepEqual(bp, bone.pose);
  }
}
writeFileSync(join(output, 'source.json'), JSON.stringify(source, null, 2));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bones: 7,
      lower: lower.id,
      upper: upper.id,
      lowerTargets: [...lowerIds],
      upperTargets: [...upperIds],
      vertices: source.skins[0].vertices.length,
      animationPath: plan.animationPath,
    },
    null,
    2,
  ),
);
console.log(
  'PASS deterministic original robot GLB, native import plan, seven-bone skin and independent lower/upper poses: ' +
    output,
);
