import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {decodeNativePoseF64Prototype} from './native-pose-f64-prototype.ts';
import {ownNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {preserveNativeJsonNumber} from '../../studio/runtime-host/native-json-number.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/native-pose-f64-prototype-before/run-ntEqZq/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8')),frames:string[]=baseline.cases[0].details.frames;
mkdirSync('artifacts/engine-functional/r15-native-pose-f64-prototype',{recursive:true});const output=mkdtempSync(resolve('artifacts/engine-functional/r15-native-pose-f64-prototype/run-')),files:string[]=[];
const percentile=(v:number[])=>[...v].sort((a,b)=>a-b)[Math.ceil(v.length*.95)-1]!;
const stats=(v:number[])=>({mean:v.reduce((a,b)=>a+b,0)/v.length,p95:percentile(v)});
function probe(frame:string,name:string){const dir=join(output,name),run=spawnSync(resolve('target/release/native-pose-wire-probe.exe'),[frame,dir],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:8*1024*1024});mkdirSync(dir,{recursive:true});const path=join(dir,'process.json');writeFileSync(path,JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(path);assert(!run.error);assert.equal(run.status,0,run.stderr+run.stdout);
 const report=JSON.parse(run.stdout),original=join(dir,'original.json'),packed=join(dir,'packed.json');files.push(original,packed);return{report,original:readFileSync(original,'utf8'),packed:readFileSync(packed,'utf8'),path};}
function bits(a:unknown,b:unknown):number {if(typeof a==='number'){assert(Object.is(a,b));return 1;}if(a&&typeof a==='object'){assert(b&&typeof b==='object');assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort());return Object.keys(a).reduce((n,k)=>n+bits((a as any)[k],(b as any)[k]),0);}assert.equal(a,b);return 0;}
let example:ReturnType<typeof probe>,catalog:any,originalObservation:any;
await runEngineGate('R15','r15-render-animation/1','native-pose-f64-prototype','DIAGNOSTIC_PROTOTYPE_CROSS_LANGUAGE_ALL_FIELDS_AND_PAIRED_CPU_NOT_INSTALLED_OR_ENDPOINT',[
 {id:'frozen-full32actor-rust-encoding-node-complete-validation-every-field-and-signed-zero',run(){let fields=0;const reports=[];
  for(const [index,path]of frames.entries()){assert.equal(hashFile(path),baseline.hashes[path]);const frame=JSON.parse(readFileSync(path,'utf8')),result=probe(path,'frame-'+index),decoded=decodeNativePoseF64Prototype(JSON.parse(result.packed),frame.payload.controller.catalog),original=JSON.parse(result.original);fields+=bits(original,decoded);fields+=bits(frame.payload.controller.observation,decoded);
   assert.equal(result.report.status,'PASS');assert.equal(result.report.rows.length,4320);assert.equal(result.report.defaultNativeOperation,false);const statsRows=[];for(let run=0;run<3;run++)for(const route of ['object','packed']){const rows=result.report.rows.filter((r:any)=>r.run===run&&r.route===route&&!r.warm);assert.equal(rows.length,600);assert(rows.every((r:any)=>Number.isFinite(r.encodeSerializeMs)&&r.encodeSerializeMs>=0));statsRows.push({run,route,samples:600,wholeEncodeSerializeMs:stats(rows.map((r:any)=>r.encodeSerializeMs)),bytes:rows[0].bytes});}reports.push({path:result.path,reports:statsRows,scope:result.report.scope});
   if(index===0){example=result;catalog=frame.payload.controller.catalog;originalObservation=original;}
  }
  const signed=JSON.parse(readFileSync(frames[0]!,'utf8')),actor=signed.payload.controller.observation.actors[31];actor.boneWorlds['bone:joint15'][3]=-0;actor.poses['bone:joint15'].translation[0]=-0;actor.socketWorld[12]=-0;actor.deformation.morphWeights[Object.keys(actor.deformation.morphWeights)[0]]=-0;
  const path=join(output,'signed-frame.json');writeFileSync(path,JSON.stringify(signed,preserveNativeJsonNumber));files.push(path);const signedResult=probe(path,'signed'),decoded=decodeNativePoseF64Prototype(JSON.parse(signedResult.packed),catalog);fields+=bits(signed.payload.controller.observation,decoded);
  return{frames:frames.length,actorsPerFrame:32,numericFieldsCompared:fields,signedZero:true,reports,prototypeOnly:true};
 }},
 {id:'canonical-base64-header-last-actor-pins-byte-budget-and-detached-untrusted-values',run(){const original=JSON.parse(example.packed);let accepted=decodeNativePoseF64Prototype(original,catalog);const stable=accepted;let rejected=0;
  const mutations:Array<(w:any)=>void>=[w=>w.extra=true,w=>w.version='unknown',w=>delete w.observation,w=>w.valuesBase64+='!',w=>w.valuesBase64+='=',w=>w.valuesBase64='A'.repeat(1284100),w=>w.valuesBase64=w.valuesBase64.slice(0,-4),w=>w.observation.tick++,w=>w.observation.actors[31].sourceHash='a'.repeat(64),w=>w.observation.actors[31].morphBaseHash='a'.repeat(64),w=>w.observation.actors[31].poseIds[0]='node:missing',w=>{const b=Buffer.from(w.valuesBase64,'base64');b.writeDoubleLE(NaN,b.length-8);w.valuesBase64=b.toString('base64');}];
  for(const [index,mutate]of mutations.entries()){const bad=structuredClone(original);mutate(bad);assert.throws(()=>{accepted=decodeNativePoseF64Prototype(bad,catalog)},'mutation '+index);assert.equal(accepted,stable);rejected++;}
  original.observation.actors[31].committedTick++;assert.deepEqual(stable,originalObservation);return{rejected,previousAcceptedObservationRetained:true,noSourceAliases:true};
 }},
 {id:'paired-node-json-parse-base64-reconstruction-and-complete-controller-admission-cost',run(){const rows:Array<{run:number;sample:number;warm:boolean;route:string;parseDecodeFullAdmissionMs:number}>=[];
  for(let run=0;run<3;run++)for(let sample=0;sample<720;sample++)for(const route of(run%2?['packed','object']:['object','packed'])){
   const began=performance.now(),result=route==='object'?ownNativeControllerRender({version:'native-controller-render/1',catalog,observation:JSON.parse(example.original)}).observation:decodeNativePoseF64Prototype(JSON.parse(example.packed),catalog),elapsedMs=performance.now()-began;
   assert.equal(result.actors.length,32);rows.push({run,sample,warm:sample<120,route,parseDecodeFullAdmissionMs:elapsedMs});
  }const path=join(output,'node-cost.json');writeFileSync(path,JSON.stringify(rows));files.push(path);const reports=[];for(let run=0;run<3;run++)for(const route of ['object','packed']){const values=rows.filter(r=>r.run===run&&r.route===route&&!r.warm).map(r=>r.parseDecodeFullAdmissionMs);assert.equal(values.length,600);reports.push({run,route,samples:600,fullCostMs:stats(values)});}
  return{path,reports,scope:'Both parse routes plus same complete controller admission, stricter than default plain pose request validation. Includes full base64/copy/reconstruction on packed route. Offline CPU experiment, not real native operation, host default path or endpoint qualification.'};
 }}
],['scripts/engine/check-r15-native-pose-f64-prototype.ts','scripts/engine/native-pose-f64-prototype.ts','crates/engine-runtime/src/bin/native-pose-wire-probe.rs','crates/engine-runtime/src/bin/native-runtime/pose_f64_prototype.rs','studio/presentation/native-controller-wire.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-animation-pose.ts','studio/runtime-host/native-json-number.ts','docs/design/R15-NATIVE-POSE-F64-PROTOTYPE-CONTRACT.json',baselinePath,...frames,'target/release/native-pose-wire-probe.exe'],()=>files);
