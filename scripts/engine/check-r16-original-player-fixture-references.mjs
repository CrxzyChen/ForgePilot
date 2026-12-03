import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const policy = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { sampleAnimationBlendTree, deriveAnimationBoneLod, inspectAnimationBoneLod } = await import(pathToFileURL(policy.referenceBundle));
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const hash = s => createHash('sha256').update(s).digest('hex');
const blend = read(policy.fixtures.blend);
assert.equal(blend.cases.length, 10); assert.equal(blend.invalid.length, 3);
for (const c of blend.cases) assert.deepEqual(sampleAnimationBlendTree(blend.source, c.tree, c.tick, c.parameters), c.expected);
for (const tree of blend.invalid) assert.throws(() => sampleAnimationBlendTree(blend.source, tree, 0, { speed: .5, sprint: .5 }));
const reduction = read(policy.fixtures.reduction);
assert.equal(reduction.cases.length, 4);
for (const c of reduction.cases) assert.deepEqual(deriveAnimationBoneLod(c.source, c.skeletonId, c.keepBoneIds), c.expected);
const quality = read(policy.fixtures.quality);
assert.equal(quality.cases.length, 5);
const modelText = readFileSync(policy.modelReference, 'utf8');
for (const c of quality.cases) {
  assert.deepEqual(JSON.parse(modelText), c.models['model:analytic-strip']);
  const sourceText = JSON.stringify(c.source);
  assert.equal(hash(sourceText), c.args.expectedSourceHash);
  const manifest = JSON.stringify({ schemaVersion: '1.0.0', assets: [{ id: 'model:analytic-strip', kind: 'mesh', status: 'ready',
    source: { type: 'model-recipe', path: 'models/strip.model.json', sourceHash: hash(modelText), modelId: 'model:analytic-strip' } }] });
  const files = new Map([[c.args.path, sourceText], ['models/strip.model.json', modelText], ['assets/asset-manifest.json', manifest]]);
  const result = inspectAnimationBoneLod(c.args, path => {
    const source = files.get(path); return source === undefined ? null : { path, source, hash: hash(source) };
  });
  assert.deepEqual(result, c.expected);
}
console.log(JSON.stringify({ status: 'PASS_CURRENT_TS_EXACT_FIXTURE_REFERENCES', blendCases: 10, blendInvalid: 3,
  reductionCases: 4, qualityCases: 5, noHistoricalProjectSdkAdmission: true }));
