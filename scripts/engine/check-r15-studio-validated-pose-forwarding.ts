import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-validated-pose-forwarding-before/run-bJx1bl/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
const wirePath='studio/presentation/native-controller-wire.ts',rootPath='studio/resource-validation/native-controller-render.ts',posePath='studio/resource-validation/native-animation-pose.ts';
const frozen=(p:string)=>{const path=join(dirname(baselinePath),baseline.sourceSnapshots[p]);assert.equal(hashFile(path),baseline.hashes[p]);return path;};
const frozenWire=frozen(wirePath),frozenRoot=frozen(rootPath),frozenPose=frozen(posePath),frames:string[]=baseline.cases[0].details.frames;
const packets=frames.map(p=>{assert.equal(hashFile(p),baseline.hashes[p]);return JSON.parse(readFileSync(p,'utf8')).payload.controller;});
mkdirSync('artifacts/engine-functional/r15-validated-pose-forwarding',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-validated-pose-forwarding/run-')),files:string[]=[];
async function module(name:string,old:boolean){
 const path=join(out,name+'.mjs'),entry=`export{packNativeControllerRender,unpackNativeControllerRender}from${JSON.stringify(resolve(wirePath).replaceAll('\\','/'))};export{copyNativeControllerRender${old?'':',ownEncodedNativeControllerRender,copyOwnedNativeControllerWire,isOwnedNativeControllerRender,readAdmissionCopies'}}from${JSON.stringify(resolve(rootPath).replaceAll('\\','/'))};`;
 await build({stdin:{contents:entry,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',packages:'external',outfile:path,logLevel:'silent',plugins:[{name:'frozen-or-passive-full-copy-count',setup(api){api.onLoad({filter:/native-(controller-wire|controller-render|animation-pose)\.ts$/},a=>{
  const original=new Map([[resolve(wirePath),frozenWire],[resolve(rootPath),frozenRoot],[resolve(posePath),frozenPose]]);
  if(old&&original.has(a.path))return{contents:readFileSync(original.get(a.path)!,'utf8'),loader:'ts',resolveDir:dirname(a.path)};
  if(!old&&a.path===resolve(rootPath)){
   let contents=readFileSync(rootPath,'utf8'),needle="export function copyNativeControllerRender(value:unknown): NonNullable<RuntimeRenderSnapshot['payload']['controller']> {";assert.equal(contents.split(needle).length,2);
   contents=contents.replace(needle,needle+'\n admissionCopies++;');return{contents:'let admissionCopies=0;export const readAdmissionCopies=()=>admissionCopies;\n'+contents,loader:'ts',resolveDir:dirname(a.path)};
  }
 });}}]});files.push(path);return import(pathToFileURL(path).href);
}
const old=await module('original',true),current=await module('instrumented-current',false);
const code=(fn:()=>unknown)=>{try{fn();assert.fail('Expected rejection');}catch(e){assert(e instanceof Error&&'code'in e,'Expected structured original error');return(e as any).code;}};
function sameWire(a:any,b:any){assert.deepEqual(a.observation,b.observation);assert.deepEqual(a.catalog,b.catalog);assert.equal(a.version,b.version);assert.deepEqual(new Uint8Array(a.values),new Uint8Array(b.values));}
function frozenTree(v:any){if(v&&typeof v==='object'){assert(Object.isFrozen(v));for(const c of Object.values(v))frozenTree(c);}}
const summary=(v:number[])=>{const sorted=[...v].sort((a,b)=>a-b);return{mean:v.reduce((a,b)=>a+b,0)/v.length,p95:sorted[Math.ceil(v.length*.95)-1]};};
await runEngineGate('R15','r15-render-animation/1','studio-validated-pose-forwarding','CONSTRUCTION_ALL_FIELDS_ORIGINAL_NEGATIVES_AND_FULL_ENCODED_ADMISSION_NOT_ENDPOINT',[
 {id:'six-full32actor-all-fields-signed-zero-full-admission-now-canonical-actors-once-and-no-caller-alias',run(){
  let fields=0;
  const compare=(a:any,b:any):void=>{if(typeof a==='number'){assert(Object.is(a,b));fields++;}else if(a&&typeof a==='object'){assert.deepEqual(Object.keys(a),Object.keys(b));for(const k of Object.keys(a))compare(a[k],b[k]);}else assert.equal(a,b);};
  for(const source of packets){
   const incoming=structuredClone(old.packNativeControllerRender(source)),expected=old.unpackNativeControllerRender(structuredClone(incoming)),copies=current.readAdmissionCopies(),accepted=current.ownEncodedNativeControllerRender(incoming);
   assert(current.isOwnedNativeControllerRender(accepted));assert.equal(current.readAdmissionCopies(),copies);assert.equal(typeof Object.getOwnPropertyDescriptor(accepted.observation,'actors')?.get,'function');
   assert.equal(accepted.observation.tick,expected.observation.tick);for(let i=0;i<3;i++)sameWire(current.packNativeControllerRender(accepted),old.packNativeControllerRender(expected));assert.equal(current.readAdmissionCopies(),copies,'Forwarding materialized canonical actors');
   new DataView(incoming.values).setFloat64(0,NaN,true);incoming.observation.actors[31].sourceHash='bad';incoming.catalog.parts[0].firstCorner=3;
   compare(expected,accepted);assert.equal(current.readAdmissionCopies(),copies+1);assert.equal(accepted.observation.actors,accepted.observation.actors);assert.equal(current.readAdmissionCopies(),copies+1);frozenTree(accepted);
   const forwarded=current.packNativeControllerRender(accepted),bytes=forwarded.values.slice(0),transferred=structuredClone(forwarded,{transfer:[forwarded.values]});assert.equal(forwarded.values.byteLength,0);assert.deepEqual(new Uint8Array(transferred.values),new Uint8Array(bytes));new DataView(transferred.values).setFloat64(0,NaN,true);compare(expected,accepted);sameWire(current.packNativeControllerRender(accepted),old.packNativeControllerRender(expected));
   const cloned=structuredClone(accepted);assert(!current.isOwnedNativeControllerRender(cloned));assert.equal(current.copyOwnedNativeControllerWire(cloned),undefined);const mutable=current.copyNativeControllerRender(accepted);mutable.observation.actors[0].socketWorld[12]=3;assert.notEqual(accepted.observation.actors[0].socketWorld[12],3);
  }
  const signed=structuredClone(packets[0]);signed.observation.actors[31].boneWorlds['bone:joint15'][3]=-0;signed.observation.actors[31].poses['bone:joint15'].translation[0]=-0;signed.observation.actors[31].socketWorld[12]=-0;signed.observation.actors[31].deformation.morphWeights[Object.keys(signed.observation.actors[31].deformation.morphWeights)[0]]=-0;
  const incoming=structuredClone(old.packNativeControllerRender(signed)),catalog=incoming.catalog;Object.defineProperty(incoming,'catalog',{enumerable:true,get(){new DataView(incoming.values).setFloat64(0,NaN,true);return catalog;}});
  compare(old.copyNativeControllerRender(signed),current.ownEncodedNativeControllerRender(incoming));
  return{frames:packets.length,numericFields:fields,signedZero:true,headerAndForwardingMaterializations:0,canonicalActorAllocationsPerLocalRead:1,lateGetterAndTransferIsolated:true,mutableCopyPreserved:true};
 }},
 {id:'original2048-all-actor-bone-matrix-quaternion-weight-pin-negatives-complete-receiver-admission-error-families',run(){
  const original=old.packNativeControllerRender(packets.at(-1));let rejected=0;
  const offsets:number[]=[];let offset=0;for(const a of original.observation.actors){offsets.push(offset);offset+=(a.boneIds.length*16+a.nodeIds.length*16+a.poseIds.length*10+16+a.morphIds.length)*8;}
  for(let actor=0;actor<32;actor++)for(let bone=0;bone<16;bone++)for(const field of ['matrix','rotation','weight','pin']){
   const bad=structuredClone(original),a=bad.observation.actors[actor],view=new DataView(bad.values),start=offsets[actor]!;
   if(field==='matrix')view.setFloat64(start+bone*16*8,NaN,true);
   if(field==='rotation'){const pose=a.poseIds.indexOf(a.boneIds[bone]),at=start+(a.boneIds.length+a.nodeIds.length)*16*8+pose*10*8+3*8;for(let i=0;i<4;i++)view.setFloat64(at+i*8,0,true);}
   if(field==='weight'){const at=start+((a.boneIds.length+a.nodeIds.length)*16+a.poseIds.length*10+16)*8;view.setFloat64(at,2,true);}
   if(field==='pin')a.morphBaseHash='a'.repeat(64);
   assert.equal(code(()=>current.ownEncodedNativeControllerRender(bad)),code(()=>old.unpackNativeControllerRender(bad)),field+' '+actor+'/'+bone);rejected++;
  }
  return{rejected,eagerOriginalErrorFamiliesEqual:true,noActorExposedBeforeLateFailure:true};
 }},
 {id:'every-numeric-lane-kind-semantic-membership-order-byte-limit-detached-and-failed-baseline',run(){
  const wire=old.packNativeControllerRender(packets[0]);let accepted=current.ownEncodedNativeControllerRender(wire);const stable=accepted;let rejected=0;
  const a=wire.observation.actors[31],actorBytes=(a.boneIds.length*16+a.nodeIds.length*16+a.poseIds.length*10+16+a.morphIds.length)*8,start=actorBytes*31,poseStart=start+(a.boneIds.length+a.nodeIds.length)*16*8,socketStart=poseStart+a.poseIds.length*10*8;
  const mutations:Array<(w:any)=>void>=[w=>w.extra=true,w=>w.version='unknown',w=>w.observation.extra=true,w=>w.observation.version='unknown',w=>w.observation.session='wrong',w=>w.observation.revision='',w=>w.observation.tick=-1,w=>w.observation.actors[31].instance=w.observation.actors[0].instance,w=>w.observation.actors[31].sourceHash='a'.repeat(64),w=>w.observation.actors[31].committedTick++,w=>w.observation.actors[31].socketId='wrong',w=>w.observation.actors[31].boneIds[15]='node:wrong',w=>w.observation.actors[31].poseIds[0]='node:missing',w=>w.observation.actors[31].morphIds[0]='bad',w=>w.observation.actors[31].constraintHash='bad',w=>w.observation.actors[31].morphHash='a'.repeat(64),w=>w.values=new SharedArrayBuffer(w.values.byteLength),w=>w.values=w.values.slice(0,-1),w=>w.values=new ArrayBuffer(963073),w=>structuredClone(w.values,{transfer:[w.values]})];
  for(const at of [start+15*8,poseStart,poseStart+3*8,poseStart+7*8,socketStart+15*8,wire.values.byteLength-8])mutations.push(w=>new DataView(w.values).setFloat64(at,NaN,true));
  mutations.push(w=>new DataView(w.values).setFloat64(start+15*8,0,true),w=>new DataView(w.values).setFloat64(socketStart+15*8,0,true));
  mutations.push(w=>{delete w.observation.actors[31];w.values=w.values.slice(0,-actorBytes);});
  for(const mutate of mutations){const bad=structuredClone(wire);mutate(bad);assert.equal(code(()=>{accepted=current.ownEncodedNativeControllerRender(bad)}),code(()=>old.unpackNativeControllerRender(bad)));assert.equal(accepted,stable);sameWire(current.packNativeControllerRender(stable),wire);rejected++;}
  const max=structuredClone(packets[0]);for(const p of max.observation.actors){while(Object.keys(p.nodeWorlds).length<128){const id='node:forward-'+Object.keys(p.nodeWorlds).length;p.nodeWorlds[id]=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];p.poses[id]={translation:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};}p.poses=Object.fromEntries(Object.entries(p.poses).reverse());}
  const maximum=old.packNativeControllerRender(max);assert.equal(maximum.values.byteLength,963072);assert.deepEqual(current.ownEncodedNativeControllerRender(maximum),old.unpackNativeControllerRender(maximum));sameWire(current.packNativeControllerRender(current.ownEncodedNativeControllerRender(maximum)),maximum);
  const empty=structuredClone(packets[0]);empty.observation.actors=[];const emptyWire=old.packNativeControllerRender(empty);assert.deepEqual(current.ownEncodedNativeControllerRender(emptyWire),old.unpackNativeControllerRender(emptyWire));structuredClone(emptyWire.values,{transfer:[emptyWire.values]});assert.equal(code(()=>current.ownEncodedNativeControllerRender(emptyWire)),code(()=>old.unpackNativeControllerRender(emptyWire)));
  return{rejected:rejected+1,maximumBytes:963072,arbitraryLegalPoseDictionaryOrder:true,emptyPacket:true,lateFailureRetainsPriorPacket:true};
 }},
 {id:'paired-three120warm600-full-encoded-admission-plus-fresh-forward-copy-not-header-only',run(){
  const input=old.packNativeControllerRender(packets[1]),rows:any[]=[],reports=[];
  for(let run=0;run<3;run++)for(const route of run%2?['encoded','original']:['original','encoded'])for(let sample=0;sample<720;sample++){
   const start=performance.now(),packet=route==='original'?old.unpackNativeControllerRender(input):current.ownEncodedNativeControllerRender(input),forwarded=route==='original'?old.packNativeControllerRender(packet):current.packNativeControllerRender(packet),elapsedMs=performance.now()-start;
   rows.push({run,route,sample,warm:sample<120,elapsedMs,bytes:forwarded.values.byteLength});sameWire(forwarded,input);
  }
  for(let run=0;run<3;run++)for(const route of ['original','encoded']){const values=rows.filter(r=>r.run===run&&r.route===route&&!r.warm).map(r=>r.elapsedMs);assert.equal(values.length,600);reports.push({run,route,samples:600,fullCostMs:summary(values)});}
  const path=join(out,'paired-cost.json');writeFileSync(path,JSON.stringify({rows,reports,scope:'Full encoded admission including detached buffer/catalog/numeric/header/pin validation and fresh send copy. Both routes compare complete forwarded bytes outside interval. Inline wall/GC, not OS CPU/default endpoint qualification.'},null,2)+'\n');files.push(path);return{path,reports,rows:4320,wholeParentPerformance:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-studio-validated-pose-forwarding.ts','studio/resource-validation/native-controller-number-admission.ts',rootPath,posePath,wirePath,'studio/presentation/native-controller-render-transport.ts','studio/presentation/native-render-bridge.ts','docs/design/R15-STUDIO-VALIDATED-POSE-FORWARDING-CONTRACT.json',baselinePath,frozenWire,frozenRoot,frozenPose,...frames],()=>files);
