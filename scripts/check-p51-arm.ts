import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { animationArmGlb } from './fixtures/animation-arm-glb.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { solveTwoBonePose } from '../studio/animation/animation-ik-pose.ts';
import { animationWorldMatrices } from '../studio/engine-math/animation-math.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-arm-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const hash = (v: string | Uint8Array) =>
  createHash('sha256').update(v).digest('hex');
const bytes = animationArmGlb();
assert.deepEqual(bytes, animationArmGlb());
writeFileSync(join(root, 'mechanical-arm.glb'), bytes);
const imported = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.import.inspect',
  {
    sourcePath: 'mechanical-arm.glb',
    expectedSourceHash: hash(bytes),
    importId: 'import:r8-arm',
    animationId: 'animation:r8-arm',
    modelId: 'model:r8-arm',
    resourceId: 'mesh:r8-arm',
    name: 'Original mechanical arm',
    ticksPerSecond: 60,
    missingNormals: 'generate-flat',
  },
);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Import original mechanical arm acceptance asset',
    operations: imported.operations,
  },
);
callImportMcp(root, 'change.apply', proposal);
const sourcePath = readdirSync(join(root, 'animations'))
  .map((p) => 'animations/' + p)
  .find(
    (p) =>
      p.endsWith('.animation.json') &&
      JSON.parse(readFileSync(join(root, p), 'utf8')).animationId ===
        'animation:r8-arm',
  )!;
const source = parseAnimationSource(
    readFileSync(join(root, sourcePath), 'utf8'),
  ),
  skeleton = source.skeletons[0];
assert.equal(skeleton.bones.length, 3);
const shoulder = skeleton.bones.find((b) => b.parentId === null)!,
  elbow = skeleton.bones.find((b) => b.parentId === shoulder.id)!,
  tip = skeleton.bones.find((b) => b.parentId === elbow.id)!;
const c = {
  rootBoneId: shoulder.id,
  jointBoneId: elbow.id,
  tipBoneId: tip.id,
  target: [1, 1, 0] as [number, number, number],
  pole: [0, 1, 0] as [number, number, number],
  minBend: Math.PI / 6,
  maxBend: (5 * Math.PI) / 6,
  weight: 1,
};
const targets: [number, number, number][] = [
  [1, 1, 0],
  [-1, 1, 0],
  [0, 1, 1],
  [4, 0, 0],
  [0, 0.1, 0],
  [0, 0, 0],
];
const cases = targets.map((target) => {
  const constraint = { ...c, target };
  const result = solveTwoBonePose(skeleton, new Map(), constraint);
  const world = animationWorldMatrices(skeleton.bones, result.poses),
    points = [shoulder, elbow, tip].map((b) => world.get(b.id)!.slice(12, 15));
  const a = points[1].map((v, i) => v - points[0][i]),
    b = points[2].map((v, i) => v - points[1][i]);
  assert(Math.abs(Math.hypot(...a) - 1) < 1e-8);
  assert(Math.abs(Math.hypot(...b) - 1) < 1e-8);
  const bend = Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        a.reduce((s, v, i) => s + v * b[i], 0),
      ),
    ),
  );
  assert(bend >= c.minBend - 1e-8 && bend <= c.maxBend + 1e-8);
  if (Math.hypot(...target) === Math.SQRT2) assert(result.residual < 1e-8);
  else {
    assert(result.solved.clamped);
    assert(result.residual > 0.1);
  }
  const replay = solveTwoBonePose(
    JSON.parse(JSON.stringify(skeleton)),
    new Map(),
    JSON.parse(JSON.stringify(constraint)),
  );
  assert.deepEqual([...replay.poses], [...result.poses]);
  return {
    target,
    bend,
    residual: result.residual,
    clamped: result.solved.clamped,
    poses: Object.fromEntries(result.poses),
    world: Object.fromEntries(world),
  };
});
const asset = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
).assets.find((a: { id: string }) => a.id === source.skins[0].meshResourceId);
const full = structuredClone(base.full),
  drawable = full.renderSnapshot.payload.drawables.find(
    (d: { animation?: unknown }) => d.animation,
  );
drawable.asset = {
  id: asset.id,
  kind: 'mesh',
  projectPath: asset.path,
  sourceHash: asset.sha256,
  derivedHash: asset.derivedHash ?? asset.sha256,
  variant: 'default',
};
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      root,
      sourcePath,
      asset,
      full,
      proposal,
      cases,
      constraint: c,
      origin: 'scripts/fixtures/animation-arm-glb.ts',
      sourceHash: hash(readFileSync(join(root, sourcePath))),
      assetHash: hash(bytes),
    },
    null,
    2,
  ),
);
console.log(
  'PASS original arm import, rigid link lengths, bend limits, reachable/unreachable targets and serialized replay: ' +
    output,
);
