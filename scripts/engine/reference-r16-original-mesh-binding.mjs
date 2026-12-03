import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { sampleAnimationSourceTick, sampleAnimationClip } from '../../studio/animation/animation-sampler.ts';
import { skinAnimationPositions } from '../../studio/animation/animation-skinning.ts';
import { linkAnimationMesh } from '../../studio/animation/animation-mesh-link.ts';
import { collectAnimationEvents } from '../../studio/animation/animation-events.ts';
import { sampleAnimationLayerInstance } from '../../studio/animation/animation-layer-instance.ts';
import { sampleAnimationMachineSkin, stepAnimationMachine } from '../../studio/animation/animation-state-machine.ts';
import { animationModelGpu } from '../../studio/animation/animation-model-gpu.ts';
import { buildModelGeometry } from '../../studio/model/model-geometry.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const contract = read(process.argv[2]);
const results = [];
const elbow = read(contract.cases[0].fixture);
for (const scenario of elbow.scenarios) {
  const source = parseAnimationSource(readFileSync(join(scenario.root, scenario.sourcePath), 'utf8'));
  const asset = read(join(scenario.root, 'assets/asset-manifest.json')).assets.find(a => a.id === scenario.meshId);
  const vertices = linkAnimationMesh(source, scenario.skinId, {
    id: asset.id, source: readFileSync(join(scenario.root, asset.source.path), 'utf8'),
  });
  for (const item of scenario.cases) {
    const actual = Object.fromEntries(skinAnimationPositions(source, scenario.skinId, vertices,
      new Map(sampleAnimationSourceTick(source, source.clips[0].id, item.tick, false).poses.map(p => [p.id, p.pose]))));
    assert.deepEqual(actual, item.positions);
  }
  results.push({kind:scenario.kind, positionsExact:true, ticks:scenario.cases.map(c => c.tick)});
}
const event = read(contract.cases[1].fixture);
const eventSource = parseAnimationSource(readFileSync(join(event.root, event.args.path), 'utf8'));
const events = collectAnimationEvents(eventSource, event.args.playback, read(join(event.root, event.args.eventPath)).markers,
  event.args.fromTick, event.args.toTick);
assert.deepEqual(events, event.remote.events);
results.push({id:contract.cases[1].id, events, exact:true});
const layer = read(contract.cases[2].fixture);
const layerSource = parseAnimationSource(readFileSync(join(layer.root, layer.sourcePath), 'utf8'));
for (const item of layer.cases) {
  const sampled = sampleAnimationLayerInstance(layerSource, read(join(layer.root, item.stackPath)), item.state);
  const actual = Object.fromEntries(sampled.palettes.find(p => p.skinId === layer.skinId).bones.map(b => [b.boneId,b.matrix]));
  assert.deepEqual(actual,item.palette);
}
results.push({id:contract.cases[2].id, palettesExact:true, cases:layer.cases.length});
const machine = read(contract.cases[3].fixture);
const machineSource = parseAnimationSource(readFileSync(join(machine.root, machine.sourcePath), 'utf8'));
const definition = read(join(machine.root, machine.machinePath));
for (const item of machine.cases) {
  assert(item.previousCheckpoint);
  const state = stepAnimationMachine(definition, item.previousCheckpoint.state, item.checkpoint.state.tick, item.parameters);
  assert.deepEqual(state,item.checkpoint.state);
  assert.deepEqual(Object.fromEntries(sampleAnimationMachineSkin(machineSource,state,machine.skinId)),item.palette);
}
results.push({id:contract.cases[3].id, advancedCheckpointsExact:true, palettesExact:true, cases:machine.cases.length});
const weights = read(contract.cases[4].fixture);
const source = parseAnimationSource(readFileSync(join(contract.cases[4].environment.AIGAME_ANIMATION_ROOT,'animations/source.animation.json'),'utf8'));
// Reconstruct only the two original neutral model edits; never admit the historical project.
const model = read('tests/fixtures/animation/deformation-strip.model.json');
model.parts[0].geometry.mesh.vertices[0].position[0] = -0.45;
model.parts[0].transform.translation = [0.25,0,0];
const modelText = JSON.stringify(model);
for (const item of weights.filter(c => c.reject !== true)) {
  const poses = new Map(sampleAnimationClip(source,source.clips[0].id,item.tick,60).poses.map(p => [p.id,p.pose]));
  const packet = animationModelGpu(source,item.skinId,modelText,poses);
  assert.deepEqual([...packet.packet.vertexBytes],item.vertexBytes);
  assert.deepEqual([...packet.packet.paletteBytes],item.paletteBytes);
  const vertices = new Map(packet.renderVertexIds.map((id,index) => [id,packet.positions[index]]));
  const expected = skinAnimationPositions(source,item.skinId,vertices,poses);
  assert.deepEqual(packet.renderVertexIds.map(id => expected.get(id)),item.expected);
}
const geometry = buildModelGeometry(modelText,{includeSourceVertexIds:true});
const mapping = geometry.meshes.map(mesh => ({partId:mesh.partId,sourcePartId:mesh.sourcePartId,
  vertexIds:mesh.indices.map(index => mesh.sourceVertexIds[index])}));
assert.deepEqual(mapping,read(contract.cases[5].fixture));
results.push({id:contract.cases[4].id,currentVertexAndPaletteBytesExact:true,positionsExact:true,valid:3,rejected:3});
results.push({id:contract.cases[5].id,currentMappingExact:true,mapping});
const ids = new Set(contract.cases.map(c => c.originalAssertionId));
const preservation = retainedRustAssertions();
const proof = preservation.proof.filter(p => ids.has(p.originId));
assert.equal(proof.length,6);
assert(proof.every(p => p.beforeHash === p.afterHash));
writeFileSync(contract.referenceOutput,JSON.stringify({status:'PASS_CURRENT_PRIVATE_MESH_EVENT_LAYER_MACHINE_REFERENCE_ONLY',results,proof,
  originalTestIdentities:preservation.originalTests,retainedMacroAssertions:preservation.retainedMacroAssertions,
  historicalProjectSdkAdmission:false,scope:'Current private CPU comparisons only; no historical/public project or SDK admission.'},null,2)+'\n',{flag:'wx'});
