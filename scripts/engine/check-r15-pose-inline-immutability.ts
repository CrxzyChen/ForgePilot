import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {ownNativeAnimationPoseObservation,validateNativeAnimationPoseObservation,isOwnedNativeAnimationPoseObservation} from '../../studio/resource-validation/native-animation-pose.ts';
import {hashFile,runEngineGate} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/pose-inline-immutability-before/run-GP62F8/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
const source='studio/resource-validation/native-animation-pose.ts',frozen=join(dirname(baselinePath),baseline.sourceSnapshots[source]);assert.equal(hashFile(frozen),baseline.hashes[source]);
const frames=baseline.cases[0].details.measurements;assert.equal(frames.length,11);
mkdirSync('artifacts/engine-functional/r15-pose-inline-immutability',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-pose-inline-immutability/run-')),oracle=join(out,'original-validator.mjs');
await build({stdin:{contents:readFileSync(frozen,'utf8'),loader:'ts',resolveDir:resolve(dirname(source))},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent'});const old=await import(pathToFileURL(oracle).href);
function frozenCount(v:any):number{if(v===null||typeof v!=='object')return 0;assert(Object.isFrozen(v));return 1+Object.values(v).reduce<number>((n,c)=>n+frozenCount(c),0);}
function counted(call:()=>any){const values=Object.values;let allocations=0;Object.values=((v:any)=>{allocations++;return values(v);}) as typeof Object.values;try{return{value:call(),allocations};}finally{Object.values=values;}}
await runEngineGate('R15','r15-render-animation/1','pose-inline-immutability','CONSTRUCTION',[
 {id:'full-original-parent32actor-eleven-epochs-equal-detached-deeply-frozen-public-mutable-zero-secondary-traversal',run(){let beforeAllocations=0,afterAllocations=0,nodes=0;
  for(const frame of frames){assert.equal(hashFile(frame.path),baseline.hashes[frame.path]);const raw=JSON.parse(readFileSync(frame.path,'utf8')).full,requests=raw.actors.map((a:any)=>({instance:a.instance,sourceHash:a.sourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]})),identity={session:raw.session,revision:raw.revision,tick:raw.tick};
   const before=counted(()=>old.ownNativeAnimationPoseObservation(raw,requests,identity)),after=counted(()=>ownNativeAnimationPoseObservation(raw,requests,identity));assert.equal(before.allocations,frame.allocations);assert.equal(after.allocations,0);assert.deepEqual(after.value,before.value);assert(after.value!==raw);assert(!Object.isFrozen(raw));assert(isOwnedNativeAnimationPoseObservation(after.value));nodes+=frozenCount(after.value);
   const mutable=validateNativeAnimationPoseObservation(raw,requests,identity);assert.deepEqual(mutable,before.value);mutable.actors[31]!.socketWorld[12]=654;raw.actors[31].socketWorld[12]=321;assert.deepEqual(after.value,before.value);assert.throws(()=>after.value.actors[31].socketWorld[12]=678,TypeError);
   beforeAllocations+=before.allocations;afterAllocations+=after.allocations;
  }return{actualEpochs:11,actors:32,beforeAllocations,afterAllocations,frozenNodes:nodes,originalEveryFieldEqual:true,defaultPerformance:'NOT_RUN'};
 }},
 {id:'negative-zero-original-mutable-input-and-marked-identity-late-actor-malformation-still-revalidated',run(){let rejected=0;
  const raw=JSON.parse(readFileSync(frames[0].path,'utf8')).full,requests=raw.actors.map((a:any)=>({instance:a.instance,sourceHash:a.sourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]})),identity={session:raw.session,revision:raw.revision,tick:raw.tick},key=Object.keys(raw.actors[31].poses)[0]!;
  raw.actors[31].socketWorld[12]=-0;raw.actors[31].poses[key].translation[0]=-0;const result=ownNativeAnimationPoseObservation(raw,requests,identity);assert(Object.is(result.actors[31]!.socketWorld[12],-0));assert(Object.is(result.actors[31]!.poses[key]!.translation[0],-0));assert.deepEqual(result,old.ownNativeAnimationPoseObservation(raw,requests,identity));
  for(const changed of [{...identity,tick:identity.tick+1},{...identity,session:'session:wrong'},{...identity,revision:'wrong'}]){assert.throws(()=>ownNativeAnimationPoseObservation(result,requests,changed));rejected++;}assert.throws(()=>ownNativeAnimationPoseObservation(result,[...requests].reverse(),identity));rejected++;
  const changes=[(r:any)=>r.actors[31].socketWorld[0]=NaN,(r:any)=>r.actors[31].poses[key].rotation=[0,0,0,0],(r:any)=>r.actors[31].deformation.morphWeights.extra=0,(r:any)=>r.actors[31].extra=true,(r:any)=>r.actors[31].committedTick++, (r:any)=>r.actors[31].boneWorlds['bone:extra']=r.actors[31].socketWorld];
  for(const change of changes){const bad=structuredClone(raw);change(bad);const copy=structuredClone(bad);assert.throws(()=>old.ownNativeAnimationPoseObservation(bad,requests,identity));assert.throws(()=>ownNativeAnimationPoseObservation(bad,requests,identity));assert.deepEqual(bad,copy);assert(!Object.isFrozen(bad));rejected++;}return{rejected,negativeZeroPreserved:true,failedInputsNotFrozen:true};
 }}
],['scripts/engine/check-r15-pose-inline-immutability.ts',source,'docs/design/R15-POSE-INLINE-IMMUTABILITY-CONTRACT.json',baselinePath,frozen,...frames.map((r:any)=>r.path)],()=>[oracle]);
