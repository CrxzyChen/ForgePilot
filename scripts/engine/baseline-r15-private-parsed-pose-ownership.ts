import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ownNativeAnimationPoseObservation} from '../../studio/resource-validation/native-animation-pose.ts';
import {runEngineGate} from './evidence.ts';
const baseline='artifacts/engine-functional/R15/pose-inline-immutability-before/run-GP62F8/result.json',frames=JSON.parse(readFileSync(baseline,'utf8')).cases[0].details.measurements;
const input='artifacts/engine-functional/R15/controller-studio-input-pixel/run-LC0elN/result.json',cycles='artifacts/engine-functional/R15/studio-same-host-cycles/run-z1QNmp/result.json';
function arrays(v:any,path:string[]=[],out:string[][]=[]){if(Array.isArray(v)&&v.every(n=>typeof n==='number'))out.push(path);else if(v&&typeof v==='object')for(const[k,c]of Object.entries(v))arrays(c,[...path,k],out);return out;}
const at=(v:any,p:string[])=>p.reduce((a,k)=>a[k],v);
await runEngineGate('R15','r15-render-animation/1','private-parsed-pose-ownership-before','BASELINE',[
 {id:'actual-full32actor-parent-numerical-arrays-all-copied-before-owning-admission',run(){let copied=0;
  for(const frame of frames){const raw=JSON.parse(readFileSync(frame.path,'utf8')).full,requests=raw.actors.map((a:any)=>({instance:a.instance,sourceHash:a.sourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]})),owned=ownNativeAnimationPoseObservation(raw,requests,raw);assert.deepEqual(owned,raw);for(const p of arrays(raw)){assert(at(raw,p)!==at(owned,p));copied++;}}
  assert(copied>0);return{epochs:frames.length,actors:32,copiedNumericArrays:copied,privateParsedDelivery:'NOT_IMPLEMENTED',scope:'Baseline allocation/ownership only, not default endpoint qualification.'};
 }},
 {id:'current-original-normal-input-and-cycle-numeric-failures-remain-frozen',run(){const i=JSON.parse(readFileSync(input,'utf8')),c=JSON.parse(readFileSync(cycles,'utf8'));assert.equal(i.cases[0].details.budgetFailuresPreserved,1);assert.equal(c.cases[0].details.budgetFailuresPreserved,1);return{input,cycles,inputFailures:i.cases[0].details.measurements.filter((m:any)=>m.inputBudget==='FAIL'),cycleFailures:c.cases[0].details.measurements.flatMap((m:any)=>m.cycles.filter((c:any)=>c.growthBudget==='FAIL')),performance:'FAIL_RETAINED'};}}
],['scripts/engine/baseline-r15-private-parsed-pose-ownership.ts','docs/design/R15-PRIVATE-PARSED-POSE-OWNERSHIP-CONTRACT.json','studio/resource-validation/native-animation-pose.ts','studio/runtime-host/adapters/native-runtime-client.ts','studio/runtime-host/native-project-session.ts',baseline,input,cycles,...frames.map((r:any)=>r.path)]);
