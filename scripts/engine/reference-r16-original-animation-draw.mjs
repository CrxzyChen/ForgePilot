import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { sampleAnimationSourceTick } from '../../studio/animation/animation-sampler.ts';
import { animationSkinPalette } from '../../studio/animation/animation-skinning.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const contract = read(process.argv[2]);
const skeleton = read(contract.cases[5].fixture);
const results = [];
for (const scenario of skeleton.scenarios) {
  const source = parseAnimationSource(readFileSync(join(scenario.root, scenario.sourcePath), 'utf8'));
  for (const item of scenario.cases) {
    const sampled = sampleAnimationSourceTick(source, source.clips[0].id, item.tick, true);
    const actual = Object.fromEntries(animationSkinPalette(source, scenario.skinId,
      new Map(sampled.poses.map(p => [p.id, p.pose]))));
    assert.deepEqual(actual, item.palette);
    results.push({ kind: scenario.kind, tick: item.tick, palette: actual, exact: true });
  }
}
assert.equal(results.length, 6);
const ids = new Set(contract.cases.map(item => item.originalAssertionId));
const proof = retainedRustAssertions().proof.filter(item => ids.has(item.originId));
assert.equal(proof.length, 6);
assert.equal(proof.reduce((sum, item) => sum + item.assertions, 0), 23);
assert(proof.every(item => item.beforeHash === item.afterHash));
writeFileSync(contract.referenceOutput, JSON.stringify({
  status: 'PASS_CURRENT_PRIVATE_SKELETON_PALETTE_REFERENCE_ONLY', results, proof,
  historicalProjectSdkAdmission: false,
  scope: 'Current private CPU palettes and source preservation; historical authoring provenance is not current project/SDK admission.',
}, null, 2) + '\n', { flag: 'wx' });
