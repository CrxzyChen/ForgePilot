import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const policy = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const api = await import(pathToFileURL(policy.referenceBundle));
const read = name => JSON.parse(readFileSync(policy.fixtures[name], 'utf8'));
// These original expectations crossed JSON.stringify into Rust; -0 is represented as 0.
// Reject nonfinite numbers rather than allowing JSON to replace them with null.
function jsonNumbers(value) {
  if (typeof value === 'number') { assert.ok(Number.isFinite(value)); return value === 0 ? 0 : value; }
  if (Array.isArray(value)) return value.map(jsonNumbers);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonNumbers(v)]));
  return value;
}
const hierarchy = read('hierarchy');
assert.equal(hierarchy.length, 20);
for (const c of hierarchy) {
  // Read-only projection into the existing internal palette reference, no project admission.
  const source = { skeletons: [{ id: 'skeleton:reference', bones: c.nodes }],
    skins: [{ id: 'skin:reference', skeletonId: 'skeleton:reference', bindMatrix: c.bindMatrix,
      bindings: c.bindings, bindingMode: c.mode }] };
  assert.deepEqual(jsonNumbers(Object.fromEntries(api.animationSkinPalette(source, 'skin:reference', new Map(Object.entries(c.poses))))), c.expected);
}
const instances = read('instances');
assert.equal(instances.length, 51);
assert.equal(instances.filter(c => c.reject === true).length, 3);
for (const c of instances) {
  const sample = () => api.sampleAnimationInstance(c.source, c.state, c.tick);
  if (c.reject === true) assert.throws(sample);
  else {
    const result = sample();
    assert.deepEqual(jsonNumbers(result), c.expected);
    const poses = new Map(result.poses.map(p => [p.id, p.pose]));
    assert.deepEqual(jsonNumbers(Object.fromEntries(api.animationSkinPalette(c.source, c.source.skins[0].id, poses))), c.palette);
  }
}
const crossfade = read('crossfade');
assert.equal(crossfade.cases.length, 13);
assert.equal(crossfade.cases.filter(c => c.reject === true).length, 2);
for (const c of crossfade.cases) {
  const sample = () => api.sampleAnimationCrossfade(crossfade.source, c.blend, c.tick);
  if (c.reject === true) assert.throws(sample);
  else assert.deepEqual(jsonNumbers(sample()), c.expected);
}
const layers = read('layers');
assert.equal(layers.cases.length, 10);
assert.equal(layers.invalid.length, 5);
for (const c of layers.cases) assert.deepEqual(jsonNumbers(api.composeAnimationPoseLayers(c.base, c.layers)), c.expected);
for (const c of layers.invalid) assert.throws(() => api.composeAnimationPoseLayers(c.base, c.layers));
console.log(JSON.stringify({ status: 'PASS_CURRENT_TS_EXACT_PLAYBACK_REFERENCES', hierarchyCases: 20,
  instanceCases: 51, instanceRejects: 3, crossfadeCases: 13, crossfadeRejects: 2,
  layerCases: 10, layerInvalid: 5, noHistoricalProjectSdkAdmission: true }));
