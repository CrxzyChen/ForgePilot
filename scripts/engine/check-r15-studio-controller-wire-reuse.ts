import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {packNativeControllerRender,unpackNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {copyNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const baseline=JSON.parse(readFileSync(baselinePath,'utf8')),production='studio/presentation/native-controller-wire.ts';
const frozen=join(dirname(baselinePath),baseline.sourceSnapshots[production]);assert.equal(hashFile(frozen),baseline.hashes[production]);
const frames:string[]=baseline.cases[0].details.frames;
const packets=frames.map(p=>{assert.equal(hashFile(p),baseline.hashes[p]);return JSON.parse(readFileSync(p,'utf8')).payload.controller;});
mkdirSync('artifacts/engine-functional/r15-controller-wire-reuse',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-wire-reuse/run-')),oracle=join(output,'original.mjs'),files=[oracle];
await build({stdin:{contents:readFileSync(frozen,'utf8'),loader:'ts',sourcefile:'native-controller-wire.ts',resolveDir:resolve(dirname(production))},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent'});
const old=await import(pathToFileURL(oracle).href);
function sameWire(a:any,b:any){assert.deepEqual(a.observation,b.observation);assert.deepEqual(a.catalog,b.catalog);assert.equal(a.version,b.version);assert.deepEqual(new Uint8Array(a.values),new Uint8Array(b.values));}
const summary=(v:number[])=>{const sorted=[...v].sort((a,b)=>a-b);return{mean:v.reduce((a,b)=>a+b,0)/v.length,p95:sorted[Math.ceil(v.length*.95)-1]};};
await runEngineGate('R15','r15-render-animation/1','studio-controller-wire-reuse','CONSTRUCTION',[
 {id:'original-full32actor-every-field-signed-zero-and-cache-detachment-through-mutation-and-transfer',run(){
  let rounds=0;
  for(const source of packets){
   const incoming=structuredClone(old.packNativeControllerRender(source)),packet=unpackNativeControllerRender(incoming),expected=old.packNativeControllerRender(old.unpackNativeControllerRender(structuredClone(incoming)));
   assert.deepEqual(packet,copyNativeControllerRender(source));
   for(let i=0;i<4;i++){const out=packNativeControllerRender(packet);sameWire(out,expected);assert.notEqual(out.values,incoming.values);new DataView(out.values).setFloat64(out.values.byteLength-8,NaN,true);rounds++;}
   new DataView(incoming.values).setFloat64(0,NaN,true);incoming.observation.actors[31].boneIds[0]='bone:wrong';incoming.catalog.parts[0].firstCorner=3;
   sameWire(packNativeControllerRender(packet),expected);
   const transferred=packNativeControllerRender(packet),copy=structuredClone(transferred,{transfer:[transferred.values]});assert.equal(transferred.values.byteLength,0);sameWire(copy,expected);sameWire(packNativeControllerRender(packet),expected);
   sameWire(packNativeControllerRender(structuredClone(packet)),expected);
  }
  const source=structuredClone(packets[0]);source.observation.actors[31].socketWorld[12]=-0;source.observation.actors[31].poses['bone:joint15'].translation[0]=-0;
  const incoming=structuredClone(old.packNativeControllerRender(source)),catalog=incoming.catalog;
  // A caller-controlled catalog getter runs after number decoding in the original validator.
  Object.defineProperty(incoming,'catalog',{enumerable:true,get(){new DataView(incoming.values).setFloat64(0,NaN,true);return catalog;}});
  const decoded=unpackNativeControllerRender(incoming);assert(Object.is(decoded.observation.actors[31]!.socketWorld[12],-0));
  sameWire(packNativeControllerRender(decoded),old.packNativeControllerRender(source));
  return{frames:packets.length,forwardingRounds:rounds,allFieldsAndBits:true,signedZero:true,lateGetterMutationCannotPoisonCache:true,freshOutputBuffers:true,clonedPacketNoOwnershipTransfer:true};
 }},
 {id:'failed-receive-retains-existing-cache-and-original-last-actor-negative-admission',run(){
  const wire=old.packNativeControllerRender(packets.at(-1)),accepted=unpackNativeControllerRender(structuredClone(wire));let rejected=0;
  for(const mutate of [(w:any)=>new DataView(w.values).setFloat64(w.values.byteLength-8,NaN,true),(w:any)=>w.observation.actors[31].morphBaseHash='a'.repeat(64),(w:any)=>w.observation.actors[31].poseIds[0]='node:missing',(w:any)=>w.observation.actors[31].committedTick++,(w:any)=>w.values=w.values.slice(0,-1),(w:any)=>structuredClone(w.values,{transfer:[w.values]})]){
   const bad=structuredClone(wire);mutate(bad);assert.throws(()=>unpackNativeControllerRender(bad));assert.throws(()=>old.unpackNativeControllerRender(bad));sameWire(packNativeControllerRender(accepted),wire);rejected++;
  }
  const untrusted=structuredClone(accepted);untrusted.observation.actors[31].poses['bone:joint15'].rotation=[0,0,0,0];Object.freeze(untrusted);assert.throws(()=>packNativeControllerRender(untrusted));
  return{rejected:rejected+1,previousPacketAndSerializationRetained:true,noCallerRegistration:true};
 }},
 {id:'paired-complete-decode-plus-forward-encode-includes-detached-cache-and-send-copy-cost',run(){
  const incoming=old.packNativeControllerRender(packets[1]),rows:any[]=[],reports=[];
  for(let run=0;run<3;run++)for(const route of run%2?['current','original']:['original','current']){
   const decoder=route==='original'?old.unpackNativeControllerRender:unpackNativeControllerRender,encoder=route==='original'?old.packNativeControllerRender:packNativeControllerRender;
   for(let i=0;i<720;i++){const start=performance.now(),decoded=decoder(incoming),forwarded=encoder(decoded),elapsed=performance.now()-start;rows.push({run,route,warm:i<120,elapsedMs:elapsed,bytes:forwarded.values.byteLength});sameWire(forwarded,incoming);}
   const measured=rows.filter(r=>r.run===run&&r.route===route&&!r.warm);assert.equal(measured.length,600);reports.push({run,route,samples:measured.length,fullCostMs:summary(measured.map(r=>r.elapsedMs))});
  }
  const path=join(output,'cost.json');writeFileSync(path,JSON.stringify({rows,reports,scope:'Both full original admission and forwarding, current includes private cache copy and fresh output copy; offline inline wall, not exclusive CPU or endpoint qualification.'},null,2)+'\n');files.push(path);
  return{path,reports,pairedRows:4320,scope:'Complete offline decode and forwarding comparison; default input/CPU/cold qualification remains independent.'};
 }}
],['scripts/engine/check-r15-studio-controller-wire-reuse.ts',production,'studio/contracts/native-controller-wire.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-animation-pose.ts',baselinePath,frozen,...frames,'docs/design/R15-STUDIO-CONTROLLER-WIRE-REUSE-CONTRACT.json'],()=>files);
