import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { animationProportionedRobotGlb, RETARGET_ROBOT_PROPORTIONS } from './fixtures/animation-proportioned-robot-glb.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import type { AnimationSkeleton } from '../studio/contracts/animation-source.ts';
import { loadProjectAnimationBinding } from '../studio/animation/animation-project-runtime.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-retarget-proportions-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const hash = (text: string | Uint8Array) =>
  createHash('sha256').update(text).digest('hex');
const bytes = animationProportionedRobotGlb();
assert.deepEqual(animationProportionedRobotGlb(), bytes);
writeFileSync(join(root, 'proportioned-robot.glb'), bytes);
const apply = (operations: unknown[]) => {
  const p = callImportMcp<{ id: string; proposalHash: string }>(
    root,
    'change.propose',
    { summary: 'Generic retarget proportions acceptance fixture', operations },
  );
  callImportMcp(root, 'change.apply', p);
  return p;
};
const imported = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.import.inspect',
  {
    sourcePath: 'proportioned-robot.glb',
    expectedSourceHash: hash(bytes),
    importId: 'import:proportioned',
    animationId: 'animation:proportioned',
    modelId: 'model:proportioned',
    resourceId: 'mesh:proportioned',
    name: 'Proportioned robot',
    ticksPerSecond: 60,
    missingNormals: 'generate-flat',
  },
);
const proposal = apply(imported.operations);
const targetPath = readdirSync(join(root, 'animations'))
  .map((p) => 'animations/' + p)
  .find(
    (p) =>
      p.endsWith('.animation.json') &&
      JSON.parse(readFileSync(join(root, p), 'utf8')).animationId ===
        'animation:proportioned',
  )!;
assert(targetPath);
const targetText = readFileSync(join(root, targetPath), 'utf8'),
  sourceText = readFileSync(join(root, base.sourcePath), 'utf8');
const target = parseAnimationSource(targetText),
  source = parseAnimationSource(sourceText);
// Resolve stable semantic roles from this authored fixture's hierarchy, never expose array slots.
function roles(s: AnimationSkeleton) {
  const one = (
    predicate: (b: AnimationSkeleton['bones'][number]) => boolean,
  ) => {
    const found = s.bones.filter(predicate);
    assert.equal(found.length, 1);
    return found[0];
  };
  const root = one((b) => b.parentId === null);
  const torso = one(
    (b) => b.parentId === root.id && s.bones.some((c) => c.parentId === b.id),
  );
  return {
    root,
    torso,
    head: one((b) => b.parentId === torso.id && b.pose.translation[0] === 0),
    leftArm: one((b) => b.parentId === torso.id && b.pose.translation[0] < 0),
    rightArm: one((b) => b.parentId === torso.id && b.pose.translation[0] > 0),
    leftLeg: one((b) => b.parentId === root.id && b.pose.translation[0] < 0),
    rightLeg: one((b) => b.parentId === root.id && b.pose.translation[0] > 0),
  };
}
const a = roles(source.skeletons[0]),
  b = roles(target.skeletons[0]);
assert(b.torso.pose.translation[1] > a.torso.pose.translation[1] * 1.5);
assert(b.rightArm.pose.translation[0] > a.rightArm.pose.translation[0] * 1.4);
const profile = {
  schemaVersion: '1.0.0',
  id: 'retarget:standard-to-proportioned',
  sourceAnimationId: source.animationId,
  targetAnimationId: target.animationId,
  sourceSkeletonId: source.skeletons[0].id,
  targetSkeletonId: target.skeletons[0].id,
  mapping: (Object.keys(a) as (keyof typeof a)[]).map((role) => ({
    sourceBoneId: a[role].id,
    targetBoneId: b[role].id,
    translationScale:
      role === 'root'
        ? b.torso.pose.translation[1] / a.torso.pose.translation[1]
        : 0,
  })),
};
const profilePath = 'animations/retarget/proportioned.retarget.json';
const preview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.retarget.preview',
  {
    sourcePath: base.sourcePath,
    targetPath,
    profilePath,
    expectedSourceHash: hash(sourceText),
    expectedTargetHash: hash(targetText),
    expectedProfileHash: null,
    profile,
  },
);
const mappingProposal = apply(preview.operations),
  profileText = readFileSync(join(root, profilePath), 'utf8');
const binding = {
  schemaVersion: '1.4.0',
  descriptorPath: null,
  sourcePath: targetPath,
  skinId: target.skins[0].id,
  retarget: {
    sourcePath: base.sourcePath,
    sourceHash: hash(sourceText),
    targetHash: hash(targetText),
    profilePath,
    profileHash: hash(profileText),
  },
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:proportioned',
    animationId: source.animationId,
    clipId: source.clips[1].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
};
const loaded = loadProjectAnimationBinding(root, binding, 'mesh:proportioned');
const reference = loadProjectAnimationBinding(
  root,
  {
    schemaVersion: '1.3.0',
    descriptorPath: null,
    sourcePath: targetPath,
    skinId: target.skins[0].id,
    state: {
      ...binding.state,
      animationId: target.animationId,
      clipId: target.clips[1].id,
    },
  },
  'mesh:proportioned',
);
for (const tick of [0, 15, 30, 45, 60]) {
  const actual = loaded.sample(tick).skin.paletteBytes,
    expected = reference.sample(tick).skin.paletteBytes;
  assert.equal(actual.length, expected.length);
  const av = new DataView(actual.buffer, actual.byteOffset),
    ev = new DataView(expected.buffer, expected.byteOffset);
  for (let i = 0; i < actual.length; i += 4)
    assert(Math.abs(av.getFloat32(i, true) - ev.getFloat32(i, true)) < 1e-5);
}
assert.deepEqual(
  loadProjectAnimationBinding(
    root,
    JSON.parse(JSON.stringify(binding)),
    'mesh:proportioned',
  ).sample(30),
  loaded.sample(30),
);
const assets = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
).assets;
const asset = assets.find((a: { id: string }) => a.id === 'mesh:proportioned');
const viewportBase = structuredClone(base),
  draw = viewportBase.full.renderSnapshot.payload.drawables.find(
    (d: { animation?: unknown }) => d.animation,
  );
draw.asset = {
  ...draw.asset,
  id: asset.id,
  derivedHash: asset.sha256,
  sourceHash: asset.sha256,
  projectPath: asset.path,
};
writeFileSync(join(output, 'viewport-base.json'), JSON.stringify(viewportBase));
mkdirSync(join(root, 'docs'), { recursive: true });
writeFileSync(
  join(root, 'docs/RETARGET_ASSET_ORIGIN.json'),
  JSON.stringify(
    {
      source: 'scripts/fixtures/animation-demo-robot-glb.ts',
      target: 'scripts/fixtures/animation-proportioned-robot-glb.ts',
      originalProceduralAssets: true,
      proportions: RETARGET_ROBOT_PROPORTIONS,
      glbHash: hash(bytes),
      roleMapping: profile.mapping,
    },
    null,
    2,
  ),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'passed',
      root,
      binding,
      mesh: 'mesh:proportioned',
      sourcePath: targetPath,
      base: join(output, 'viewport-base.json'),
      proposal,
      mappingProposal,
      proportions: RETARGET_ROBOT_PROPORTIONS,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  'PASS two complete proportioned robot rigs, MCP import/map, target palettes and reload: ' +
    output,
);
