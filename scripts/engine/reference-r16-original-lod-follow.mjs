import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { animationBoneLodResources } from '../../studio/animation/animation-bone-lod-resources.ts';
import { animationLodResources } from '../../studio/animation/animation-lod-resources.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const contract = read(process.argv[2]);
const results = [];
for (const [index, capture, expected] of [
  [1, animationBoneLodResources, 'expectedBoneLod'],
  [4, animationLodResources, 'expectedLod'],
]) {
  const item = contract.cases[index], fixture = read(item.fixture);
  const actual = capture(fixture.root, [fixture.package.scene]);
  assert.deepEqual(actual, fixture[expected]);
  results.push({ id: item.id, expectedField: expected, actual, exact: true });
}
const originalIds = new Set(contract.cases.map(item => item.originalAssertionId));
const proof = retainedRustAssertions().proof.filter(item => originalIds.has(item.originId));
assert.equal(proof.length, 6);
assert(proof.every(item => item.beforeHash === item.afterHash));
writeFileSync(contract.referenceOutput, JSON.stringify({
  status: 'PASS_CURRENT_PRIVATE_RESOURCE_CAPTURE_REFERENCE_ONLY',
  results, proof, historicalProjectSdkAdmission: false,
  scope: 'Private resource capture comparison and source preservation; no project or public SDK admission.',
}, null, 2) + '\n', { flag: 'wx' });
