import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { sampleAnimationSourceTick } from '../../studio/animation/animation-sampler.ts';
import { animationSkinPalette } from '../../studio/animation/animation-skinning.ts';
import { retainedRustAssertions } from './rust-preservation.ts';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const contract = read(process.argv[2]);
const snapshot = read(contract.cases[1].fixture);
const binding = snapshot.payload.drawables[0].animation;
const source = parseAnimationSource(readFileSync(join(contract.cases[1].environment.AIGAME_AUTHORED_ANIMATION_PROJECT, binding.sourcePath), 'utf8'));
const palettes = [0, 30].map(tick => {
  const sample = sampleAnimationSourceTick(source, binding.state.clipId, tick, binding.state.loop);
  return {tick, palette: Object.fromEntries(animationSkinPalette(source, binding.skinId, new Map(sample.poses.map(p => [p.id, p.pose]))))};
});
assert.notDeepEqual(palettes[0].palette, palettes[1].palette);
assert.equal(read(contract.cases[0].fixture).snapshot.payload.drawables[0].animation.schemaVersion, '1.0.0');
const ids = new Set(contract.cases.map(item => item.originalAssertionId));
const proof = retainedRustAssertions().proof.filter(item => ids.has(item.originId));
assert.equal(proof.length, 2);
assert.equal(proof.reduce((sum, item) => sum + item.assertions, 0), 8);
assert(proof.every(item => item.beforeHash === item.afterHash));
writeFileSync(contract.referenceOutput, JSON.stringify({status:'PASS_PRIVATE_FIXTURE_SCOPE_ALIGNMENT_ONLY', palettes, proof,
  historicalProjectSdkAdmission:false, oracleChanged:false,
  scope:'Original skinned sampling-counter case and nonidentical tick0/30 authored clip input; original node fixture failure remains a separate unaccepted variant. No product fix or public legacy project/SDK admission.'},null,2)+'\n',{flag:'wx'});
