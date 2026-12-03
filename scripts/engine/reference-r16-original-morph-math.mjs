import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { compileAnimationMorphGpuInput } from '../../studio/animation/animation-morph-gpu-input.ts';
import { sampleAnimationMorphWeights,sampleAnimationMachineMorphWeights } from '../../studio/animation/animation-morph.ts';
import { sampleAnimationLayerMorphWeights } from '../../studio/animation/animation-morph-layers.ts';
import { animationMorphResources } from '../../studio/animation/animation-morph-resources.ts';
import { retargetAnimationMorphWeights } from '../../studio/animation/animation-morph-retarget.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const contract=read(process.argv[2]),results=[];
for(const index of [0,1]) {
  const data=read(contract.cases[index].fixture),base=new Uint8Array(data.base),before=base.slice();
  const apply=compileAnimationMorphGpuInput({targets:data.targets},index===1?data.matrix:undefined);
  for(const sample of data.samples) {
    const bytes=apply(base,data.vertexIds??data.ids,sample.weights);
    if(index===0) assert.deepEqual([...bytes],sample.vertexBytes);
    else {
      const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
      sample.expected.forEach((vertex,i)=>vertex.forEach((x,j)=>assert(Math.abs(view.getFloat32(i*128+j*4,true)-x)<2e-6)));
    }
    for(let i=0;i<base.length/128;i++) assert.deepEqual(bytes.slice(i*128+64,(i+1)*128),base.slice(i*128+64,(i+1)*128));
    assert.deepEqual(base,before);
  }
  results.push({id:contract.cases[index].id,samples:data.samples.length,currentCornerBytesExact:index===0,partFrameOriginalTolerance:index===1?2e-6:null,influencesAndBaseExact:true});
}
const capture=read(contract.cases[2].fixture),request=capture.request;
const {resources}=animationMorphResources(capture.root,[request.scene,...Object.values(request.scenes),...Object.values(request.prefabs)]);
assert.deepEqual(resources,capture.resources);
results.push({id:contract.cases[2].id,resourcesExact:true,resourceCount:Object.keys(resources).length});
const layers=read(contract.cases[3].fixture);
for(const item of layers.cases) assert.deepEqual(sampleAnimationLayerMorphWeights(layers.morph,layers.source,item.stack,item.state),item.expected);
assert.throws(()=>sampleAnimationLayerMorphWeights(layers.morph,layers.source,layers.invalid.stack,layers.invalid.state));
results.push({id:contract.cases[3].id,cases:layers.cases.length,exact:true,invalidRejected:true});
const machine=read(contract.cases[4].fixture);
for(const item of machine.samples) assert.deepEqual(sampleAnimationMachineMorphWeights(machine.morph,machine.source,item.state),item.expected);
assert(Math.abs(sampleAnimationMachineMorphWeights(machine.defaults,machine.source,machine.state)[machine.morph.targets[0].id]+0.25)<1e-12);
assert.throws(()=>sampleAnimationMachineMorphWeights(machine.morph,machine.source,machine.invalid));
results.push({id:contract.cases[4].id,samples:machine.samples.length,exact:true,defaultWeight:-0.25,invalidRejected:true});
const sampling=read(contract.cases[5].fixture);
for(const item of sampling.samples) assert.deepEqual(sampleAnimationMorphWeights(item.morph,sampling.source,item.state,item.tick),item.expected);
results.push({id:contract.cases[5].id,samples:sampling.samples.length,invalidResources:sampling.invalid.length,exact:true});
const retarget=read(contract.cases[6].fixture);
for(const item of retarget.samples) assert.deepEqual(retargetAnimationMorphWeights(retarget.source,retarget.target,item.weights,retarget.profile),item.expected);
for(const profile of retarget.invalid) assert.throws(()=>retargetAnimationMorphWeights(retarget.source,retarget.target,{},profile));
results.push({id:contract.cases[6].id,samples:retarget.samples.length,invalidProfiles:retarget.invalid.length,exact:true});
const ids=new Set(contract.cases.map(c=>c.originalAssertionId)),preservation=retainedRustAssertions();
const proof=preservation.proof.filter(p=>ids.has(p.originId));
assert.equal(proof.length,7);assert(proof.every(p=>p.beforeHash===p.afterHash));
writeFileSync(contract.referenceOutput,JSON.stringify({status:'PASS_CURRENT_PRIVATE_MORPH_REFERENCE_ONLY',results,proof,
  originalTestIdentities:preservation.originalTests,retainedMacroAssertions:preservation.retainedMacroAssertions,
  historicalProjectSdkAdmission:false,scope:'Private CPU math/capture comparison only; original thresholds and input bytes retained. No current WebGL/SDK/Studio performance acceptance.'},null,2)+'\n',{flag:'wx'});
