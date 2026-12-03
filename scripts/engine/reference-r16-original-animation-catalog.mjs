import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readAnimationMorphRetargetResource,sampleAnimationMorphRetargetResource } from '../../studio/animation/animation-morph-retarget-resource.ts';
import { animationScriptResources,animationScriptMachines,animationScriptLayers } from '../../studio/animation/animation-script-resources.ts';
import { sampleAnimationNodeMeshTransform } from '../../studio/animation/animation-node-mesh.ts';
import { sampleAnimationMorphWeights,deformAnimationMorph } from '../../studio/animation/animation-morph.ts';
import { transformAnimationPoint } from '../../studio/engine-math/animation-math.ts';
import { sampleAnimationInstanceBatch } from '../../studio/animation/animation-batch.ts';
import { animationGpuPacket } from '../../studio/animation/animation-gpu-packet.ts';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { linkAnimationMesh } from '../../studio/animation/animation-mesh-link.ts';
import { sampleAnimationClip } from '../../studio/animation/animation-sampler.ts';
import { skinAnimationPositions } from '../../studio/animation/animation-skinning.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const contract=read(process.argv[2]),results=[];
const retarget=read(contract.cases[0].fixture);
const resource=readAnimationMorphRetargetResource(retarget.root,retarget.animation,'mesh:face',retarget.binding);
for(const [index,tick] of [0,15,30,60,75].entries()) assert.deepEqual(sampleAnimationMorphRetargetResource(resource,tick),retarget.samples[index]);
results.push({id:contract.cases[0].id,samples:5,weightsAndSourceTicksExact:true});
const documents=request=>[request.scene,...Object.values(request.scenes??{}),...Object.values(request.prefabs??{})];
const catalog=read(contract.cases[1].fixture);
assert.deepEqual(animationScriptResources(catalog.root,documents(catalog.request)),catalog.resources);
results.push({id:contract.cases[1].id,catalogExact:true});
const node=read(contract.cases[2].fixture);
for(const item of node.cases) {
  const matrix=sampleAnimationNodeMeshTransform(node.source,'mesh-binding:face','mesh:face','part:face',item.state,item.tick);
  const weights=sampleAnimationMorphWeights(node.morph,node.source,item.state,item.tick).weights;
  const positions=[...deformAnimationMorph(node.morph,node.vertices,weights).values()].map(v=>transformAnimationPoint(matrix,v.position));
  assert.deepEqual(matrix,item.matrix);assert.deepEqual(weights,item.weights);assert.deepEqual(positions,item.positions);
}
results.push({id:contract.cases[2].id,cases:node.cases.length,invalidSources:node.invalid.length,matricesWeightsAndPositionsExact:true,noSkinning:true});
const layers=read(contract.cases[3].fixture),docs=documents(layers.request);
assert.deepEqual(animationScriptResources(layers.root,docs),layers.sources);
assert.deepEqual(animationScriptMachines(layers.root,docs),layers.machines);
assert.deepEqual(animationScriptLayers(layers.root,docs),layers.layers);
results.push({id:contract.cases[3].id,sourceMachineAndLayerCatalogsExact:true});
const batch=read(contract.cases[4].fixture),actualBatch=sampleAnimationInstanceBatch(batch.source,batch.states,batch.tick);
assert.deepEqual(actualBatch.samples,batch.expected.samples);assert.deepEqual(actualBatch.stats,batch.expected.stats);
results.push({id:contract.cases[4].id,instances:256,uniqueSamples:2,reusedSamples:254,poses:768,exact:true});
const source=parseAnimationSource(readFileSync('tests/fixtures/animation/deformation-strip.animation.json','utf8'));
const positions=linkAnimationMesh(source,source.skins[0].id,{id:'model:analytic-strip',source:readFileSync('tests/fixtures/animation/deformation-strip.model.json','utf8')});
const vertices=[...positions].flatMap(([vertexId,position])=>[0,1].map(seam=>({vertexId,position,
  normal:[0,0,1],tangent:[1,0,0,1],outlineNormal:[0,0,1],uv:[seam,0.5]})));
for(const item of read(contract.cases[5].fixture).samples) {
  const poses=new Map(sampleAnimationClip(source,source.clips[0].id,item.tick,60).poses.map(p=>[p.id,p.pose]));
  const packet=animationGpuPacket(source,source.skins[0].id,vertices,poses);
  assert.deepEqual([...packet.vertexBytes],item.vertexBytes);assert.deepEqual([...packet.nativeBytes],item.nativeBytes);assert.deepEqual([...packet.paletteBytes],item.paletteBytes);
  const expected=skinAnimationPositions(source,source.skins[0].id,positions,poses);
  assert.deepEqual(vertices.map(v=>expected.get(v.vertexId)),item.expected);
}
results.push({id:contract.cases[5].id,samples:3,currentPacketBytesAndPositionsExact:true});
const snapshotCase=contract.cases[6],descriptor=read(snapshotCase.fixture),root=snapshotCase.environment.AIGAME_SNAPSHOT_ROOT;
for(const item of [descriptor.source,descriptor.mapping,descriptor.animation,...descriptor.dependencies]) {
  const bytes=readFileSync(join(root,item.path));assert.equal(bytes.length,item.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);
}
results.push({id:snapshotCase.id,persistedNeutralInputHashesExact:true,currentTsImportRebuild:'NOT_RUN'});
const ids=new Set(contract.cases.map(c=>c.originalAssertionId)),preservation=retainedRustAssertions();
const proof=preservation.proof.filter(p=>ids.has(p.originId));assert.equal(proof.length,7);assert(proof.every(p=>p.beforeHash===p.afterHash));
writeFileSync(contract.referenceOutput,JSON.stringify({status:'PASS_CURRENT_PRIVATE_ANIMATION_CATALOG_REFERENCE_ONLY',results,proof,
  originalTestIdentities:preservation.originalTests,retainedMacroAssertions:preservation.retainedMacroAssertions,
  historicalProjectSdkAdmission:false,scope:'Private resource/cpu/packet comparisons and neutral snapshot input hashes only; no public project or SDK admission, TS import rebuild, WebGL or Studio qualification.'},null,2)+'\n',{flag:'wx'});
