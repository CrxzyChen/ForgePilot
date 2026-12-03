import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {readJson,hashFile,runEngineGate} from './evidence.ts';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {copyNativeControllerResourceCatalog} from '../../studio/resource-validation/native-controller-render.ts';

const baseline=process.argv.includes('--baseline');
const source='studio/resource-validation/native-controller-number-admission.ts';
const frozen='artifacts/engine-functional/r18-pose-label-admission/original.ts';
const contract='docs/testing/R18-POSE-LABEL-ADMISSION-v1.json';
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const prior=readJson(basis),frames=prior.cases[0].details.frames;
const snapshots=frames.map(p=>{assert.equal(hashFile(p),prior.hashes[p]);return readJson(p);});
const base=resolve('artifacts/engine-functional/r18-pose-label-admission');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'checks-')),artifacts=[];
async function load(path,name){
 let code=readFileSync(path,'utf8');
 const marker='const semantic=(v:unknown,prefix:string):v is string=>';assert.equal(code.split(marker).length,2);
 code=code.replace(marker,'const rawSemantic=(v:unknown,prefix:string):v is string=>');
 code+='\nconst measured:Record<string,number>={};function semantic(v:unknown,prefix:string):v is string{measured[prefix]=(measured[prefix]??0)+1;return rawSemantic(v,prefix)}\nexport function measuredWork(){const result={...measured};for(const key of Object.keys(measured))delete measured[key];return result;}\n';
 const pathOut=join(out,name+'.mjs');
 await build({stdin:{contents:code,resolveDir:resolve(dirname(source)),loader:'ts',sourcefile:resolve(path)},bundle:true,platform:'node',format:'esm',outfile:pathOut,logLevel:'silent'});
 artifacts.push(pathOut);return import(pathToFileURL(pathOut).href);
}
const original=await load(frozen,'original'),candidate=await load(baseline?frozen:source,'candidate');
const rows=[],raw=join(out,'observations.json');artifacts.push(raw);
const save=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');save();
const admit=(m,value,transfer=false)=>m[transfer?'admitTransferredNativeControllerNumbers':'admitNativeControllerNumbers'](value,copyNativeControllerResourceCatalog);
const full=(m,value)=>m.materializeNativeControllerNumbers(value);
function outcome(m,wire,transfer=false){try{return{value:full(m,admit(m,wire,transfer))};}catch(e){return{error:e.code??e.message};}}
function pair(input,transfer=false){const left=structuredClone(input),right=structuredClone(input),a=outcome(original,left,transfer),b=outcome(candidate,right,transfer);assert.deepEqual(b,a);return a;}
const cases=[{
 id:'six-original32actor-frames-full-parity-and-zero-warm-label-revalidation',run(){
  let oldChecks=0,newChecks=0;
  for(const snapshot of snapshots){const wire=packNativeControllerRender(snapshot.payload.controller);
   for(const m of [original,candidate]){admit(m,structuredClone(wire));m.measuredWork();}
   const a=admit(original,structuredClone(wire)),b=admit(candidate,structuredClone(wire));
   assert.deepEqual(full(original,a),snapshot.payload.controller.observation);assert.deepEqual(full(candidate,b),full(original,a));
   const old=original.measuredWork(),next=candidate.measuredWork();
   const count=r=>['bone','node','morph'].reduce((n,k)=>n+(r[k]??0),0);
   oldChecks+=count(old);newChecks+=count(next);rows.push({tick:snapshot.tick,old,next});save();
  }
  assert(oldChecks>0);assert.equal(newChecks,0,'UNCHANGED_PRIVATE_LABELS_MUST_NOT_REPEAT_SEMANTIC_MATCHES');
  return{captures:6,actorsPerCapture:32,oldChecks,newChecks};
 }
},{id:'warm-numeric-corruption-layout-errors-isolation-and-transfer-match-original',run(){
 const wire=packNativeControllerRender(snapshots[0].payload.controller);let comparisons=0,rejected=0;
 const mutations=[
  w=>w.observation.actors[31].boneIds[0]='bad',w=>w.observation.actors[31].nodeIds[0]='bad',
  w=>w.observation.actors[31].poseIds[0]='bone:missing',w=>w.observation.actors[31].boneIds.reverse(),
  w=>w.observation.actors[31].poseIds.reverse(),w=>w.observation.actors[31].morphIds[1]='bad',
  w=>w.observation.actors[31].morphIds[1]=w.observation.actors[31].morphIds[0],
  w=>w.observation.actors[31].committedTick++,w=>w.observation.actors[31].instance=w.observation.actors[0].instance,
  w=>w.observation.actors[31].sourceHash='0'.repeat(64),w=>w.observation.actors[31].constraintHash='0'.repeat(64),
  w=>w.observation.tick++,w=>w.observation.session='bad',w=>w.observation.actors[31].boneIds.pop(),
  w=>w.observation.actors[31].poseIds.push('bone:extra'),w=>w.observation.actors[31].nodeIds.push('node:extra'),
  w=>{delete w.observation.actors[31].boneIds[1];},
  w=>new DataView(w.values).setFloat64(3*8,2,true),
  w=>new DataView(w.values).setFloat64(w.values.byteLength-8,2,true),
 ];
 for(const value of [NaN,Infinity,-Infinity])for(const offset of [0,wire.values.byteLength/2,wire.values.byteLength-8])mutations.push(w=>new DataView(w.values).setFloat64(offset,value,true));
 for(const transfer of [false,true])for(const mutate of mutations){const w=structuredClone(wire);mutate(w);const r=pair(w,transfer);comparisons++;if(r.error)rejected++;assert(pair(wire,transfer).value);}
 const owned=admit(candidate,structuredClone(wire)),before=full(candidate,owned);
 const copy=structuredClone(wire),isolated=admit(candidate,copy);copy.observation.actors[0].boneIds[0]='bone:changed';new Uint8Array(copy.values).fill(0);
 assert.deepEqual(full(candidate,isolated),before);
 for(let i=0;i<100;i++) {const w=structuredClone(wire);for(const a of w.observation.actors){a.morphIds=['morph:x'+i,'morph:y'+i];}assert(pair(w).value);comparisons++;}
 const zero=structuredClone(wire);new DataView(zero.values).setFloat64(0,-0,true);assert(pair(zero).value);comparisons++;
 assert.deepEqual(full(candidate,owned),before);rows.push({comparisons,rejected,evictionLayouts:100,callerIsolated:true,signedZero:true});save();return rows.at(-1);
 }},{id:'warm-layout-proof-still-rejects-every-bone-matrix-and-pose-quaternion',run(){
 const wire=packNativeControllerRender(snapshots[0].payload.controller);let offset=0,rejected=0;
 // Both decoders start from a successful packet so every private proof is warm.
 assert(pair(wire).value);
 for(const actor of wire.observation.actors){
  const poseOffset=offset+(actor.boneIds.length+actor.nodeIds.length)*16*8;
  for(let bone=0;bone<actor.boneIds.length;bone++)for(const transfer of [false,true]){
   const matrix=structuredClone(wire);new DataView(matrix.values).setFloat64(offset+bone*16*8+3*8,0.5,true);
   assert.equal(pair(matrix,transfer).error,'NATIVE_ANIMATION_POSE_INVALID');rejected++;
   const rotation=structuredClone(wire),index=actor.poseIds.indexOf(actor.boneIds[bone]);assert(index>=0);
   const view=new DataView(rotation.values);for(let i=0;i<4;i++)view.setFloat64(poseOffset+index*10*8+(3+i)*8,0,true);
   assert.equal(pair(rotation,transfer).error,'NATIVE_ANIMATION_POSE_INVALID');rejected++;
  }
  offset+=((actor.boneIds.length+actor.nodeIds.length)*16+actor.poseIds.length*10+16+actor.morphIds.length)*8;
 }
 assert.equal(offset,wire.values.byteLength);assert.equal(rejected,2048);assert(pair(wire).value);
 rows.push({rejected,actors:32,bonesPerActor:16,copyAndTransfer:true});save();return rows.at(-1);
 }}];
await runEngineGate('R18','r18-engine-qualification/1',baseline?'pose-label-admission-baseline':'pose-label-admission','PRIVATE_LABEL_PROOF_WORK_AND_ORIGINAL_ERROR_PARITY',cases,
 [process.argv[1],source,frozen,contract,basis,...frames,'studio/resource-validation/native-controller-render.ts','studio/presentation/native-controller-wire.ts'],()=>artifacts);
