import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {hashFile,runEngineGate} from './evidence.ts';
const ownershipPath='artifacts/engine-functional/R15/studio-controller-ownership-before/run-XAGeba/result.json';
const ownership=JSON.parse(readFileSync(ownershipPath,'utf8'));
const validators=['studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-animation-pose.ts'];
const frozen=validators.map(path=>join(dirname(ownershipPath),ownership.sourceSnapshots[path]));
for(let i=0;i<validators.length;i++)assert.equal(hashFile(frozen[i]!),ownership.hashes[validators[i]!]);
const referencePath='artifacts/engine-functional/R15/studio-controller-prewarm-before/run-fr4SlR/result.json';
const reference=JSON.parse(readFileSync(referencePath,'utf8'));
const original=JSON.parse(readFileSync(reference.cases[0].details.path,'utf8'));
const frames:string[]=reference.cases[0].details.reports.flatMap((r:any)=>[0,1,2].map(i=>join(dirname(r.raw),'frame-'+i+'.json')));
for(const path of frames)assert.equal(hashFile(path),original.artifactHashes[path]);
await runEngineGate('R15','r15-render-animation/1','studio-controller-number-wire-before','BASELINE',[{
 id:'immutable-original-complete32actor-fields-and-validators-no-default-wiring',run(){
  for(const path of frames){const packet=JSON.parse(readFileSync(path,'utf8')).payload.controller;assert.equal(packet.observation.actors.length,32);}
  return{validators:Object.fromEntries(validators.map((p,i)=>[p,frozen[i]])),frames,prototypeOnly:true,defaultObjectWireUnchanged:true};
 }
}],['scripts/engine/baseline-r15-studio-controller-number-wire.ts','docs/design/R15-STUDIO-CONTROLLER-NUMBER-WIRE-CONTRACT.json',ownershipPath,referencePath,reference.cases[0].details.path,...frozen,...frames]);
