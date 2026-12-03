import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeUiHostV2 } from '../../studio/runtime-host/native-ui-host-v2.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { prepareNativeUiLayoutSourceV2 } from '../../studio/compiler/native-ui-prepared-source-v2.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import type { NativeUiPublicationV2, NativeUiNodeV2 } from '../../studio/contracts/native-ui-publication-v2.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const buildPath=process.argv[2]!;
const build=JSON.parse(readFileSync(buildPath,'utf8'));assert.equal(build.status,'PASS');
const executable=build.cases[0].details.processBinary.path;
assert.equal(hashFile(executable),build.cases[0].details.processBinary.sha256);
const base=resolve('artifacts/engine-functional/r16-ui-json-override');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),fixture=createUiAudioTargetFixture(out);
const document=join(fixture.root,'ui/main.ui.json'),source=prepareNativeUiLayoutSourceV2(readFileSync(document,'utf8'),hashFile(document));
const initial:NativeUiPublicationV2[]=[];
const options={executable,projectRoot:fixture.root,observeWork:false,publish:(p:NativeUiPublicationV2)=>{initial.push(p);}};
type Mutable<T> = { -readonly [K in keyof T]: T[K] extends object ? Mutable<T[K]> : T[K] };
const request=NativeRuntimeClient.prototype.request,decode=NativeRuntimeClient.prototype.requestDecoded;
const empty={childProcesses:0,activeRequests:0,queuedRequests:0,queuedBytes:0,responseBufferBytes:0,timeoutHandles:0,hostPending:0,hostQueuedBytes:0,publicationsInFlight:0,sourceNodes:0,retainedNodes:0};
await runEngineGate('R16','r16-private-branded-fresh-json-ui-validator/1','ui-json-override','PRIVATE_OVERRIDE_OWNERSHIP_NOT_RSS',[
 {id:'prototype-request-overrides-remain-strict-with-zero-root-and-nested-getters',async run(){
  let getterCalls=0;const cases=[];
  for(const mode of ['root-getter','nested-getter','hidden','symbol']){
   const host=await NativeUiHostV2.open(options,source,[1280,720]);
   const node=structuredClone(initial.at(-1)!.updates.find(n=>n.id==='row-000')!) as Mutable<NativeUiNodeV2>;node.text='external';
   const reply={revision:1,delta:{updates:[node],removed:[],order:null},focus:null,work:null};
   if(mode==='root-getter')Object.defineProperty(reply,'revision',{enumerable:true,get(){getterCalls++;return 1;}});
   if(mode==='nested-getter')Object.defineProperty(node.bounds,'x',{enumerable:true,get(){getterCalls++;return 0;}});
   if(mode==='hidden')Object.defineProperty(reply,'revision',{value:1,enumerable:false});
   if(mode==='symbol')Object.defineProperty(node,Symbol('extra'),{value:1});
   let overriddenCalls=0;NativeRuntimeClient.prototype.request=function<T>(){overriddenCalls++;return Promise.resolve(reply as T);};
   try{
    await assert.rejects(host.request({op:'patch',id:'row-000',text:'external'}),{code:'NATIVE_UI_PUBLICATION_INVALID'});
    assert.equal(overriddenCalls,1);assert.equal(host.summary.closed,true);assert.equal(getterCalls,0);
   }finally{NativeRuntimeClient.prototype.request=request;await host.dispose();}
   assert.deepEqual(host.residency,empty);cases.push({mode,overriddenCalls,getterCalls,closed:true});
  }
  return{cases,getterCalls};
 }},
 {id:'valid-overridden-caller-graph-is-detached-frozen-and-not-mutated',async run(){
  const host=await NativeUiHostV2.open(options,source,[1280,720]);
  const node=structuredClone(initial.at(-1)!.updates.find(n=>n.id==='row-000')!) as Mutable<NativeUiNodeV2>;node.text='external';
  const reply={revision:1,delta:{updates:[node],removed:[],order:null},focus:null,work:null},before=structuredClone(reply);
  NativeRuntimeClient.prototype.request=function<T>(){return Promise.resolve(reply as T);};
  try{
   const result=await host.request({op:'patch',id:'row-000',text:'external'}),p=result.publication!;
   assert.deepEqual(reply,before);assert(!Object.isFrozen(node));assert(Object.isFrozen(p.updates[0]!.bounds));
   node.text='changed after delivery';node.bounds.x=99;assert.equal(p.updates[0]!.text,'external');assert.notEqual(p.updates[0]!.bounds.x,99);
   assert.equal(host.work.dispatchedRequests,1);
   return{callerUnchanged:true,detached:true,frozen:true,hotNativeDispatches:0};
  }finally{NativeRuntimeClient.prototype.request=request;await host.dispose();assert.deepEqual(host.residency,empty);}
 }},
 {id:'overridden-decoder-uses-original-request-and-never-brands-caller-results',async run(){
  const host=await NativeUiHostV2.open(options,source,[1280,720]);let decoderCalls=0;
  NativeRuntimeClient.prototype.requestDecoded=function(){decoderCalls++;throw Error('overridden decoder must not be called');};
  try{
   const result=await host.request({op:'patch',id:'row-000',text:'ordinary native'});assert.equal(result.publication!.updates[0]!.text,'ordinary native');
   assert.equal(decoderCalls,0);assert.equal(host.work.dispatchedRequests,2);
   return{decoderCalls,nativeRequests:2,ordinaryNativePatch:true};
  }finally{NativeRuntimeClient.prototype.requestDecoded=decode;await host.dispose();assert.deepEqual(host.residency,empty);}
 }}
],[process.argv[1]!,buildPath,executable,'studio/runtime-host/native-ui-host-v2.ts','studio/runtime-host/adapters/native-runtime-client.ts','studio/resource-validation/native-ui-publication-v2.ts'],()=>fixture.files);
