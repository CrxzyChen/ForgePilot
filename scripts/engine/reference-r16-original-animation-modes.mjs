import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { sampleAnimationMachineMorphWeights } from '../../studio/animation/animation-morph.ts';
import { rebaseAnimationLayerRootMotion } from '../../studio/animation/animation-layer-root-motion.ts';
import { retainedRustAssertions } from './rust-preservation.ts';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const contract = read(process.argv[2]);
const machine = read(contract.cases[2].fixture);
const draw = machine.snapshot.payload.drawables[0];
const source = parseAnimationSource(readFileSync(join(machine.root, draw.animation.sourcePath), 'utf8'));
const morph = read(join(machine.root, draw.morph.morphPath));
const weights = sampleAnimationMachineMorphWeights(morph, source, draw.animation.machine.state);
assert.deepEqual(weights, machine.expected);
const rootSnapshot = read(contract.cases[5].fixture);
const rootDraw = rootSnapshot.payload.drawables[0];
const root = contract.cases[5].environment.AIGAME_ROOT_DRAW_PROJECT;
const rootSource = parseAnimationSource(readFileSync(join(root, rootDraw.animation.sourcePath), 'utf8'));
const stack = read(join(root, rootDraw.animation.layerStack.path));
const actor = rebaseAnimationLayerRootMotion(rootSource, stack, rootDraw.animation.layerStack.state,
  rootDraw.rootMotion.target, {translation:[0,0,0],rotation:[0,0,0,1]}, true);
assert.deepEqual(actor.translation, rootDraw.transform3d.position);
assert.deepEqual(actor.rotation, rootDraw.transform3d.rotation);
const ids = new Set(contract.cases.map(item => item.originalAssertionId));
const proof = retainedRustAssertions().proof.filter(item => ids.has(item.originId));
assert.equal(proof.length, 6);
assert.equal(proof.reduce((sum,item)=>sum+item.assertions,0),44);
assert(proof.every(item=>item.beforeHash===item.afterHash));
writeFileSync(contract.referenceOutput,JSON.stringify({status:'PASS_CURRENT_PRIVATE_MACHINE_MORPH_AND_ROOT_REBASE_REFERENCE_ONLY',weights,actor,proof,
  historicalProjectSdkAdmission:false, historicalWebGlBaselineReplaced:false,
  scope:'Current private CPU reference only. Historical WebGL PNG bytes are frozen original oracles, not current Studio/two-host SDK qualification.'},null,2)+'\n',{flag:'wx'});
