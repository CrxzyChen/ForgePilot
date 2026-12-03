import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-presentation-pose-admission-before/run-caHuPb/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
const sources=['studio/presentation/native-controller-wire.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-controller-number-admission.ts','studio/resource-validation/native-animation-pose.ts'];
const frozen=sources.map(p=>{const f=join(dirname(baselinePath),baseline.sourceSnapshots[p]);assert.equal(hashFile(f),baseline.hashes[p]);return f;});
const frames:string[]=baseline.cases[0].details.frames,packets=frames.map(p=>{assert.equal(hashFile(p),baseline.hashes[p]);return JSON.parse(readFileSync(p,'utf8')).payload.controller;});
mkdirSync('artifacts/engine-functional/r15-presentation-pose-admission',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-presentation-pose-admission/run-')),files:string[]=[];
async function module(old:boolean){
 const path=join(out,old?'original.mjs':'current.mjs'),entry=`export{packNativeControllerRender,unpackNativeControllerRender}from${JSON.stringify(resolve(sources[0]).replaceAll('\\','/'))};export{copyNativeControllerRender,isOwnedNativeControllerRender,copyOwnedNativeControllerWire}from${JSON.stringify(resolve(sources[1]).replaceAll('\\','/'))};${old?'':`export{readFieldAllocations}from${JSON.stringify(resolve(sources[2]).replaceAll('\\','/'))};`}`;
 await build({stdin:{contents:entry,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',packages:'external',outfile:path,logLevel:'silent',plugins:[{name:'frozen-original-and-passive-field-allocation-counter',setup(api){api.onLoad({filter:/native-(controller-wire|controller-render|controller-number-admission|animation-pose)\.ts$/},a=>{
  const index=sources.findIndex(p=>resolve(p)===a.path);if(old&&index>=0)return{contents:readFileSync(frozen[index],'utf8'),loader:'ts',resolveDir:dirname(a.path)};
  if(!old&&a.path===resolve(sources[2])){let contents=readFileSync(a.path,'utf8');const needle='const take=(offset:number,count:number)=>{';assert.equal(contents.split(needle).length,2);contents=contents.replace(needle,needle+'fieldAllocations++;');return{contents:'let fieldAllocations=0;export const readFieldAllocations=()=>fieldAllocations;\n'+contents,loader:'ts',resolveDir:dirname(a.path)};}
 });}}]});files.push(path);return import(pathToFileURL(path).href);
}
const old=await module(true),current=await module(false);
const code=(fn:()=>unknown)=>{try{fn();assert.fail('Expected rejection');}catch(e){assert(e instanceof Error&&'code'in e);return(e as any).code;}};
let fields=0;
function compare(a:any,b:any):void{if(typeof a==='number'){assert(Object.is(a,b));fields++;}else if(a&&typeof a==='object'){assert.deepEqual(Object.keys(a),Object.keys(b));for(const k of Object.keys(a))compare(a[k],b[k]);}else assert.equal(a,b);}
function frozenTree(v:any){if(v&&typeof v==='object'){assert(Object.isFrozen(v));for(const child of Object.values(v))frozenTree(child);}}
function renderingFields(packet:any){return packet.observation.actors.map((a:any)=>({boneWorlds:a.boneWorlds,nodeWorlds:a.nodeWorlds,socketWorld:a.socketWorld,deformation:a.deformation}));}
const summary=(v:number[])=>{const s=[...v].sort((a,b)=>a-b);return{mean:v.reduce((a,b)=>a+b,0)/v.length,p95:s[Math.ceil(v.length*.95)-1]};};
await runEngineGate('R15','r15-render-animation/1','studio-presentation-pose-admission','CONSTRUCTION_FULL_ENCODED_VALIDATION_CANONICAL_FIELDS_ON_READ_NOT_ENDPOINT',[
 {id:'six-full32actor-original-every-field-key-order-signedzero-lazy-reads-full-clone-and-mutable-isolation',run(){
  for(const source of packets){
   const incoming=structuredClone(old.packNativeControllerRender(source)),expected=old.unpackNativeControllerRender(structuredClone(incoming)),before=current.readFieldAllocations(),accepted=current.unpackNativeControllerRender(incoming);
   assert(current.isOwnedNativeControllerRender(accepted));assert.equal(current.readFieldAllocations(),before);assert.equal(accepted.observation.tick,expected.observation.tick);
   const actors=accepted.observation.actors;assert.equal(current.readFieldAllocations(),before);assert(Object.isFrozen(actors));assert.equal(actors,accepted.observation.actors);
   const required=renderingFields(accepted);assert(current.readFieldAllocations()>before);const afterRequired=current.readFieldAllocations();compare(renderingFields(expected),required);assert.equal(current.readFieldAllocations(),afterRequired);assert.equal(actors[0].boneWorlds,actors[0].boneWorlds);
   new DataView(incoming.values).setFloat64(0,NaN,true);incoming.observation.actors[31].sourceHash='bad';incoming.catalog.parts[0].firstCorner=3;
   compare(expected,accepted);assert(current.readFieldAllocations()>afterRequired,'Unused local poses were unexpectedly materialized by renderingFields');const all=current.readFieldAllocations();compare(expected,accepted);assert.equal(current.readFieldAllocations(),all);frozenTree(accepted);
   compare(expected,structuredClone(accepted));assert.deepEqual(JSON.parse(JSON.stringify(accepted)),JSON.parse(JSON.stringify(expected)));
   const copy=current.copyNativeControllerRender(accepted);copy.observation.actors[0].socketWorld[12]=3;assert.notEqual(accepted.observation.actors[0].socketWorld[12],3);
   const clone=structuredClone(accepted);assert(!current.isOwnedNativeControllerRender(clone));assert.equal(current.copyOwnedNativeControllerWire(clone),undefined);
   const sent=current.packNativeControllerRender(accepted),bytes=sent.values.slice(0),moved=structuredClone(sent,{transfer:[sent.values]});assert.equal(sent.values.byteLength,0);assert.deepEqual(new Uint8Array(moved.values),new Uint8Array(bytes));new DataView(moved.values).setFloat64(0,NaN,true);compare(expected,accepted);
  }
  const signed=structuredClone(packets[0]);signed.observation.actors[31].boneWorlds['bone:joint15'][3]=-0;signed.observation.actors[31].poses['bone:joint15'].translation[0]=-0;signed.observation.actors[31].socketWorld[12]=-0;signed.observation.actors[31].deformation.morphWeights[Object.keys(signed.observation.actors[31].deformation.morphWeights)[0]]=-0;
  const input=structuredClone(old.packNativeControllerRender(signed)),catalog=input.catalog;Object.defineProperty(input,'catalog',{enumerable:true,get(){new DataView(input.values).setFloat64(0,NaN,true);return catalog;}});compare(old.copyNativeControllerRender(signed),current.unpackNativeControllerRender(input));
  return{frames:6,numericComparisons:fields,headerAndActorArrayNumericAllocations:0,requiredFieldsExcludeLocalPoseAllocation:true,allFieldCloneAndJsonComplete:true,callerAndTransferIsolated:true};
 }},
 {id:'original2048-late-actor-all-bone-matrix-rotation-weight-and-resource-negatives-error-families-equal-before-read',run(){
  const original=old.packNativeControllerRender(packets.at(-1)),offsets:number[]=[];let offset=0,rejected=0;
  for(const a of original.observation.actors){offsets.push(offset);offset+=(a.boneIds.length*16+a.nodeIds.length*16+a.poseIds.length*10+16+a.morphIds.length)*8;}
  for(let actor=0;actor<32;actor++)for(let bone=0;bone<16;bone++)for(const field of ['matrix','rotation','weight','pin']){
   const bad=structuredClone(original),a=bad.observation.actors[actor],view=new DataView(bad.values),start=offsets[actor]!;
   if(field==='matrix')view.setFloat64(start+bone*16*8,NaN,true);
   if(field==='rotation'){const pose=a.poseIds.indexOf(a.boneIds[bone]),at=start+(a.boneIds.length+a.nodeIds.length)*16*8+pose*10*8+3*8;for(let i=0;i<4;i++)view.setFloat64(at+i*8,0,true);}
   if(field==='weight')view.setFloat64(start+((a.boneIds.length+a.nodeIds.length)*16+a.poseIds.length*10+16)*8,2,true);
   if(field==='pin')a.morphBaseHash='a'.repeat(64);
   const before=current.readFieldAllocations();assert.equal(code(()=>current.unpackNativeControllerRender(bad)),code(()=>old.unpackNativeControllerRender(bad)));assert.equal(current.readFieldAllocations(),before);rejected++;
  }return{rejected,allRejectBeforeCanonicalFieldAllocation:true,originalErrorFamilies:true};
 }},
 {id:'every-lane-family-identity-semantic-and-detached-byte-bound-max-empty-dictionary-order-atomic-prior-baseline',run(){
  const original=old.packNativeControllerRender(packets[0]),a=original.observation.actors[31],actorBytes=(a.boneIds.length*16+a.nodeIds.length*16+a.poseIds.length*10+16+a.morphIds.length)*8,start=31*actorBytes,pose=start+(a.boneIds.length+a.nodeIds.length)*16*8,socket=pose+a.poseIds.length*10*8;
  let accepted=current.unpackNativeControllerRender(original),rejected=0;const stable=accepted;
  const mutations:Array<(w:any)=>void>=[w=>w.extra=true,w=>w.version='unknown',w=>w.observation.extra=true,w=>w.observation.version='unknown',w=>w.observation.session='wrong',w=>w.observation.revision='',w=>w.observation.tick=-1,w=>w.observation.actors[31].instance=w.observation.actors[0].instance,w=>w.observation.actors[31].sourceHash='a'.repeat(64),w=>w.observation.actors[31].committedTick++,w=>w.observation.actors[31].socketId='wrong',w=>w.observation.actors[31].boneIds[15]='node:wrong',w=>w.observation.actors[31].poseIds[0]='node:missing',w=>w.observation.actors[31].morphIds[0]='bad',w=>w.observation.actors[31].constraintHash='bad',w=>w.observation.actors[31].morphHash='a'.repeat(64),w=>w.values=new SharedArrayBuffer(w.values.byteLength),w=>w.values=w.values.slice(0,-1),w=>w.values=new ArrayBuffer(963073),w=>structuredClone(w.values,{transfer:[w.values]})];
  for(const at of [start+15*8,pose,pose+3*8,pose+7*8,socket+15*8,original.values.byteLength-8])mutations.push(w=>new DataView(w.values).setFloat64(at,NaN,true));
  mutations.push(w=>new DataView(w.values).setFloat64(start+15*8,0,true),w=>new DataView(w.values).setFloat64(socket+15*8,0,true),w=>{delete w.observation.actors[31];w.values=w.values.slice(0,-actorBytes);});
  for(const mutate of mutations){const bad=structuredClone(original);mutate(bad);assert.equal(code(()=>{accepted=current.unpackNativeControllerRender(bad)}),code(()=>old.unpackNativeControllerRender(bad)));assert.equal(accepted,stable);rejected++;}
  const max=structuredClone(packets[0]);for(const p of max.observation.actors){while(Object.keys(p.nodeWorlds).length<128){const id='node:admission-'+Object.keys(p.nodeWorlds).length;p.nodeWorlds[id]=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];p.poses[id]={translation:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};}p.poses=Object.fromEntries(Object.entries(p.poses).reverse());}
  const wire=old.packNativeControllerRender(max);assert.equal(wire.values.byteLength,963072);compare(old.unpackNativeControllerRender(wire),current.unpackNativeControllerRender(wire));
  const empty=structuredClone(packets[0]);empty.observation.actors=[];const emptyWire=old.packNativeControllerRender(empty);compare(old.unpackNativeControllerRender(emptyWire),current.unpackNativeControllerRender(emptyWire));structuredClone(emptyWire.values,{transfer:[emptyWire.values]});assert.equal(code(()=>current.unpackNativeControllerRender(emptyWire)),code(()=>old.unpackNativeControllerRender(emptyWire)));
  return{rejected:rejected+1,maximumBytes:963072,arbitraryDictionaryOrder:true,priorPacketRetained:true};
 }},
 {id:'paired-three120warm600-complete-admission-and-required-fields-plus-separate-complete-all-field-cost',run(){
  const wire=old.packNativeControllerRender(packets[1]),expected=old.unpackNativeControllerRender(wire),rows:any[]=[],reports=[];
  for(const demand of ['render-required','all-fields'])for(let run=0;run<3;run++)for(const route of run%2?['current','original']:['original','current'])for(let sample=0;sample<720;sample++){
   const start=performance.now(),packet=route==='original'?old.unpackNativeControllerRender(wire):current.unpackNativeControllerRender(wire),value=demand==='render-required'?renderingFields(packet):structuredClone(packet),elapsedMs=performance.now()-start;
   rows.push({demand,run,route,sample,warm:sample<120,elapsedMs});assert.deepEqual(value,demand==='render-required'?renderingFields(expected):structuredClone(expected));
  }
  for(const demand of ['render-required','all-fields'])for(let run=0;run<3;run++)for(const route of ['original','current']){const values=rows.filter(r=>r.demand===demand&&r.run===run&&r.route===route&&!r.warm).map(r=>r.elapsedMs);assert.equal(values.length,600);reports.push({demand,run,route,samples:600,fullCostMs:summary(values)});}
  const path=join(out,'paired-cost.json');writeFileSync(path,JSON.stringify({rows,reports,scope:'Complete detached full admission plus all renderer-required fields, and separate all-field clone; wall/GC, not OSCPU or endpoint qualification.'}));files.push(path);return{path,reports,rows:rows.length,parentPerformance:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-studio-presentation-pose-admission.ts',...sources,'studio/workspace/native-runtime-controller-transport.ts','studio/presentation/native-controller-render-transport.ts','docs/design/R15-STUDIO-PRESENTATION-POSE-ADMISSION-CONTRACT.json',baselinePath,...frozen,...frames],()=>files);
