/** Isolated actor-phase scheduling; production files remain unchanged. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CADENCE-PHASES.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cadence-phases-candidate-')),sources=[];
for(const row of spec.sources){
 assert.equal(hashFile(row.path),row.sha256);assert.equal(hashFile(row.snapshot),row.sha256);
 let code=readFileSync(row.path,'utf8').replaceAll('\r\n','\n');const changes=[];
 const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);changes.push([a,b]);};
 if(row.path.endsWith('selected-animation-cadence.ts')){
  patch('  poseFrame: number;','  poseFrame: number;\n  refreshAfter: number;');
  patch('export class SelectedAnimationCadence {',`export class SelectedAnimationCadence {
  private readonly policy:'synchronous/1'|'actor-phase/1';
  constructor(policy:'synchronous/1'|'actor-phase/1'='synchronous/1'){
    if(policy!=='synchronous/1'&&policy!=='actor-phase/1')throw Error('NATIVE_ANIMATION_CADENCE_POLICY_INVALID');
    this.policy=policy;
  }
  private refreshInterval(actor:string,frame:number,cadence:1|2|4){
    if(this.policy==='synchronous/1'||cadence===1)return cadence;
    let hash=2166136261;
    for(let i=0;i<actor.length;i++)hash=Math.imul(hash^actor.charCodeAt(i),16777619)>>>0;
    return (hash%cadence-frame%cadence+cadence)%cadence||cadence;
  }`);
  patch('frame - row.poseFrame >= row.cadence','frame - row.poseFrame >= row.refreshAfter');
  patch('frame - previous.poseFrame >= cadence','frame - previous.poseFrame >= previous.refreshAfter');
  patch('        poseFrame: refresh ? frame : previous.poseFrame,','        poseFrame: refresh ? frame : previous.poseFrame,\n        refreshAfter: refresh ? this.refreshInterval(input.actor,frame,cadence) : previous.refreshAfter,');
 }else patch('cadence:new SelectedAnimationCadence(),','cadence:new SelectedAnimationCadence(\'actor-phase/1\'),');
 const candidate=join(out,row.path.split(/[\\/]/).at(-1));writeFileSync(candidate,code);
 sources.push({path:row.path,originalSha256:row.sha256,candidate,sha256:hashFile(candidate),changes});
}
const manifest=join(out,'manifest.json');writeFileSync(manifest,JSON.stringify({identity:'n08-cadence-phases-candidate/1',contract,contractSha256:hashFile(contract),sources,qualification:'NOT_RUN'},null,2));
console.log(JSON.stringify({manifest}));
