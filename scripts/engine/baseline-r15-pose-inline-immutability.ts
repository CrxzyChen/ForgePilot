import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ownNativeAnimationPoseObservation} from '../../studio/resource-validation/native-animation-pose.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const receipt='artifacts/engine-functional/R15/pose-delta-experiment/run-rH73G5/result.json',r=JSON.parse(readFileSync(receipt,'utf8'));
const frames=Object.keys(r.artifactHashes).filter(p=>/packet-\d+\.json$/u.test(p)).sort();
assert.equal(frames.length,11);for(const p of frames)assert.equal(hashFile(p),r.artifactHashes[p]);
await runEngineGate('R15','r15-render-animation/1','pose-inline-immutability-before','BASELINE',[
 {id:'actual-full32actor-owning-validator-second-generic-walk-value-array-allocations',run(){
  const measurements=frames.map(path=>{const observation=JSON.parse(readFileSync(path,'utf8')).full;
   const requests=observation.actors.map((a:any)=>({instance:a.instance,sourceHash:a.sourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]})),identity={session:observation.session,revision:observation.revision,tick:observation.tick};
   const values=Object.values;let allocations=0,numericalArrayEntries=0;
   Object.values=((value:any)=>{allocations++;if(Array.isArray(value))numericalArrayEntries+=value.length;return values(value);}) as typeof Object.values;
   let owned;try{owned=ownNativeAnimationPoseObservation(observation,requests,identity);}finally{Object.values=values;}
   assert.deepEqual(owned,observation);assert.equal(owned.actors.length,32);assert(allocations>0);assert(numericalArrayEntries>0);
   return{path,tick:observation.tick,allocations,numericalArrayEntries};
  });return{measurements,scope:'Actual allocation count of temporary Object.values arrays in full owning validation, not heap retained bytes or default timing qualification.'};
 }}
],['scripts/engine/baseline-r15-pose-inline-immutability.ts','studio/resource-validation/native-animation-pose.ts','docs/design/R15-POSE-INLINE-IMMUTABILITY-CONTRACT.json',receipt,...frames]);
