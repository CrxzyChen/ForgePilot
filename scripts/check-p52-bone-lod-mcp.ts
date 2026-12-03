import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { inspectAnimationBoneLod } from '../studio/animation/animation-bone-lod-command.ts';
const output = mkdtempSync(resolve('artifacts/p52-bone-lod-mcp-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const root = manager.createProject({
  parentDirectory: output,
  name: 'Bone LOD Quality Fixture',
}).root;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const source = readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
  model = readFileSync(
    'tests/fixtures/animation/deformation-strip.model.json',
    'utf8',
  );
mkdirSync(join(root, 'animations'));
mkdirSync(join(root, 'models'), { recursive: true });
const path = 'animations/strip.animation.json',
  modelPath = 'models/strip.model.json';
writeFileSync(join(root, path), source);
writeFileSync(join(root, modelPath), model);
const manifest = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
);
manifest.assets.push({
  id: 'model:analytic-strip',
  kind: 'mesh',
  status: 'ready',
  source: {
    type: 'model-recipe',
    path: modelPath,
    modelId: 'model:analytic-strip',
    sourceHash: hash(model),
  },
});
writeFileSync(
  join(root, 'assets/asset-manifest.json'),
  JSON.stringify(manifest),
);
const args = {
  path,
  expectedSourceHash: hash(source),
  skeletonId: 'skeleton:chain',
  keepBoneIds: [],
  maxPositionError: 0.01,
  sampleStepTicks: 0.25,
};
type Report = ReturnType<typeof inspectAnimationBoneLod>;
const rejected = callImportMcp<Report>(
  root,
  'animation.bone_lod.inspect',
  args,
);
assert(!rejected.accepted);
assert(!('derivedSource' in rejected));
assert(rejected.maxMeasuredError > 2);
const full = callImportMcp<Report>(root, 'animation.bone_lod.inspect', {
  ...args,
  keepBoneIds: ['bone:arm'],
  maxPositionError: 0,
});
assert(full.accepted);
assert.equal(full.maxMeasuredError, 0);
assert.equal(readFileSync(join(root, path), 'utf8'), source);
assert.equal(readFileSync(join(root, modelPath), 'utf8'), model);
// A rigid child can be removed without losing articulation: retained parent still animates.
const mild = JSON.parse(source);
mild.clips[0].tracks = mild.clips[0].tracks.filter(
  (t: { target: { id: string } }) => t.target.id !== 'bone:arm',
);
const mildText = JSON.stringify(mild);
writeFileSync(join(root, path), mildText);
const accepted = callImportMcp<Report>(root, 'animation.bone_lod.inspect', {
  ...args,
  expectedSourceHash: hash(mildText),
  maxPositionError: 1e-10,
});
assert(accepted.accepted);
assert.equal(accepted.reduction.afterBindings, 1);
assert.equal(accepted.derivedSource!.skeletons[0].bones.length, 1);
const multi = structuredClone(mild),
  extra = JSON.parse(source).clips[0];
extra.id += '-extra';
for (const track of extra.tracks) {
  track.id += '-extra';
  for (const key of track.keys) key.id += '-extra';
}
multi.clips.push(extra);
const multiText = JSON.stringify(multi);
writeFileSync(join(root, path), multiText);
const multiReport = callImportMcp<Report>(root, 'animation.bone_lod.inspect', {
  ...args,
  expectedSourceHash: hash(multiText),
});
assert(!multiReport.accepted);
assert.equal(multiReport.reports[0].clips.length, 2);
assert(multiReport.reports[0].clips[1].maxError > 2);
// A second affected skin must not escape the same quality gate.
const twoSkins = JSON.parse(source);
twoSkins.skins.push({
  ...structuredClone(twoSkins.skins[0]),
  id: 'skin:second',
});
const twoSkinsText = JSON.stringify(twoSkins);
writeFileSync(join(root, path), twoSkinsText);
const twoSkinReport = callImportMcp<Report>(
  root,
  'animation.bone_lod.inspect',
  {
    ...args,
    expectedSourceHash: hash(twoSkinsText),
  },
);
assert(!twoSkinReport.accepted);
assert.deepEqual(
  twoSkinReport.reports.map((r) => r.skinId),
  ['skin:chain', 'skin:second'],
);
assert(twoSkinReport.reports.every((r) => r.clips[0].maxError > 2));
writeFileSync(join(root, path), mildText);
// Simulate revision drift after dependency capture but before returning a report.
for (const changedPath of [path, modelPath, 'assets/asset-manifest.json']) {
  let reads = 0;
  const driftAt = changedPath === modelPath ? 3 : 2;
  assert.throws(
    () =>
      inspectAnimationBoneLod(
        { ...args, expectedSourceHash: hash(mildText) },
        (requested) => {
          const text = readFileSync(join(root, requested), 'utf8');
          const drift = requested === changedPath && ++reads >= driftAt;
          return {
            path: requested,
            source: text,
            hash: hash(text + (drift ? '\n' : '')),
          };
        },
      ),
    /ANIMATION_BONE_LOD_STALE/,
  );
}
callImportMcp(root, 'animation.bone_lod.inspect', args, { expectError: true });
callImportMcp(
  root,
  'animation.bone_lod.inspect',
  { ...args, expectedSourceHash: hash(mildText), sampleStepTicks: 0.0001 },
  { expectError: true },
);
writeFileSync(join(root, modelPath), model + '\n');
callImportMcp(
  root,
  'animation.bone_lod.inspect',
  { ...args, expectedSourceHash: hash(mildText) },
  { expectError: true },
);
writeFileSync(join(root, modelPath), model);
assert.equal(readFileSync(join(root, path), 'utf8'), mildText);
manager.closeProject();
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      rejected,
      accepted,
      fullDetailZeroError: true,
      allClipsAndSkinsChecked: true,
      midInspectionRevisionDriftRejected: true,
      staleAndBudgetRejected: true,
      noWrites: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS bone LOD real MCP error gate, accepted reduction, dependency hashes and no writes: ' +
    output,
);
