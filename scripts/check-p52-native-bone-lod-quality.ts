import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { inspectAnimationBoneLod } from '../studio/animation/animation-bone-lod-command.ts';
const output = mkdtempSync(resolve('artifacts/p52-native-bone-lod-quality-'));
const original = JSON.parse(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const modelText = readFileSync(
  'tests/fixtures/animation/deformation-strip.model.json',
  'utf8',
);
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const path = 'animations/strip.animation.json',
  modelPath = 'models/strip.model.json';
const manifest = JSON.stringify({
  schemaVersion: '1.0.0',
  assets: [
    {
      id: 'model:analytic-strip',
      kind: 'mesh',
      status: 'ready',
      source: {
        type: 'model-recipe',
        path: modelPath,
        sourceHash: hash(modelText),
        modelId: 'model:analytic-strip',
      },
    },
  ],
});
const mild = structuredClone(original);
mild.clips[0].tracks = mild.clips[0].tracks.filter(
  (t: { target: { id: string } }) => t.target.id !== 'bone:arm',
);
const multi = structuredClone(mild),
  extra = structuredClone(original.clips[0]);
extra.id += '-extra';
for (const t of extra.tracks) {
  t.id += '-extra';
  for (const k of t.keys) k.id += '-extra';
}
multi.clips.push(extra);
const twoSkins = structuredClone(original);
twoSkins.skins.push({
  ...structuredClone(twoSkins.skins[0]),
  id: 'skin:second',
});
const cases = [
  { source: original, keepBoneIds: [], accepted: false },
  { source: original, keepBoneIds: ['bone:arm'], accepted: true },
  { source: mild, keepBoneIds: [], accepted: true },
  { source: multi, keepBoneIds: [], accepted: false },
  { source: twoSkins, keepBoneIds: [], accepted: false },
].map(({ source, keepBoneIds, accepted }) => {
  const text = JSON.stringify(source);
  const files = new Map([
    [path, text],
    [modelPath, modelText],
    ['assets/asset-manifest.json', manifest],
  ]);
  const args = {
    path,
    expectedSourceHash: hash(text),
    skeletonId: 'skeleton:chain',
    keepBoneIds,
    maxPositionError: 0.01,
    sampleStepTicks: 0.25,
  };
  const expected = inspectAnimationBoneLod(args, (path) => {
    const source = files.get(path);
    return source === undefined ? null : { path, source, hash: hash(source) };
  });
  assert.equal(expected.accepted, accepted);
  return {
    source,
    models: { 'model:analytic-strip': JSON.parse(modelText) },
    args,
    expected,
  };
});
writeFileSync(
  join(output, 'native-fixture.json'),
  JSON.stringify({ cases }, null, 2),
);
console.log(
  'PASS shared quality reference: full/reduced/rigid/multi-clip/multi-skin; native fixture ' +
    output,
);
