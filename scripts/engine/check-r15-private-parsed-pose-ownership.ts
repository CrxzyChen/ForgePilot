import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {ownTransferredNativeAnimationPoseObservation,ownNativeAnimationPoseObservation,validateNativeAnimationPoseObservation,isOwnedNativeAnimationPoseObservation} from '../../studio/resource-validation/native-animation-pose.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/private-parsed-pose-ownership-before/run-utnRP3/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8')),source='studio/resource-validation/native-animation-pose.ts',frozen=join(dirname(baselinePath),baseline.sourceSnapshots[source]);assert.equal(hashFile(frozen),baseline.hashes[source]);
const frames=Object.keys(baseline.hashes).filter(p=>/packet-\d+\.json$/u.test(p));assert.equal(frames.length,11);
mkdirSync('artifacts/engine-functional/r15-private-parsed-pose-ownership',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-private-parsed-pose-ownership/run-')),oracle=join(out,'original-validator.mjs');
await build({stdin:{contents:readFileSync(frozen,'utf8'),loader:'ts',resolveDir:resolve(dirname(source))},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent'});const old=await import(pathToFileURL(oracle).href);
function arrays(v:any,path:string[]=[],out:string[][]=[]){if(Array.isArray(v)&&v.every(n=>typeof n==='number'))out.push(path);else if(v&&typeof v==='object')for(const[k,c]of Object.entries(v))arrays(c,[...path,k],out);return out;}
const at=(v:any,p:string[])=>p.reduce((a,k)=>a[k],v);
const requests=(raw:any)=>raw.actors.map((a:any)=>({instance:a.instance,sourceHash:a.sourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}));
function frozenTree(v:any){if(v&&typeof v==='object'){assert(Object.isFrozen(v));for(const c of Object.values(v))frozenTree(c);}}
function client(code:string){return new NativeRuntimeClient({executable:process.execPath,args:['-e',code],projectRoot:process.cwd()});}
await runEngineGate('R15','r15-render-animation/1','private-parsed-pose-ownership','CONSTRUCTION',[
 {id:'eleven-actual-full-parent-epochs-all-fields-original-equal-private-numerical-arrays-frozen-public-copies-independent',run(){let reused=0;
  for(const p of frames){assert.equal(hashFile(p),baseline.hashes[p]);const raw=JSON.parse(readFileSync(p,'utf8')).full,req=requests(raw),original=old.ownNativeAnimationPoseObservation(raw,req,raw),privateGraph=structuredClone(raw),owned=ownTransferredNativeAnimationPoseObservation(privateGraph,req,raw),publicOwned=ownNativeAnimationPoseObservation(raw,req,raw),mutable=validateNativeAnimationPoseObservation(raw,req,raw);
   assert.deepEqual(owned,original);assert(isOwnedNativeAnimationPoseObservation(owned));frozenTree(owned);
   for(const path of arrays(raw)){assert(at(privateGraph,path)===at(owned,path));assert(at(publicOwned,path)!==at(raw,path));assert(at(mutable,path)!==at(raw,path));assert(Object.isFrozen(at(owned,path)));reused++;}
   raw.actors[31].socketWorld[12]=789;mutable.actors[31]!.socketWorld[12]=456;assert.deepEqual(owned,original);assert(!Object.isFrozen(raw));assert(!Object.isFrozen(mutable));
  }assert.equal(reused,baseline.cases[0].details.copiedNumericArrays);return{actualEpochs:11,actors:32,reusedPrivateNumericArrays:reused,originalCopiedArrays:reused,allFieldsOriginalEqual:true,publicDetachmentUnchanged:true,defaultPerformance:'NOT_RUN'};
 }},
 {id:'signed-zero-stale-identity-order-late-actor-malformed-array-all-original-rejection-families',run(){const raw=JSON.parse(readFileSync(frames[0]!,'utf8')).full,req=requests(raw),key=Object.keys(raw.actors[31].poses)[0]!;
  raw.actors[31].socketWorld[12]=-0;raw.actors[31].poses[key].translation[0]=-0;const owned=ownTransferredNativeAnimationPoseObservation(structuredClone(raw),req,raw);assert(Object.is(owned.actors[31]!.socketWorld[12],-0));assert.deepEqual(owned,old.ownNativeAnimationPoseObservation(raw,req,raw));let rejected=0;
  for(const identity of [{...raw,tick:raw.tick+1},{...raw,session:'session:wrong'},{...raw,revision:'wrong'}]){assert.throws(()=>ownTransferredNativeAnimationPoseObservation(structuredClone(raw),req,identity));rejected++;}
  assert.throws(()=>ownTransferredNativeAnimationPoseObservation(structuredClone(raw),[...req].reverse(),raw));rejected++;
  for(const change of [(r:any)=>r.actors[31].socketWorld[0]=NaN,(r:any)=>r.actors[31].poses[key].rotation=[0,0,0,0],(r:any)=>r.actors[31].extra=true,(r:any)=>r.actors[31].committedTick++, (r:any)=>r.actors[31].socketWorld.pop(),(r:any)=>r.actors[31].deformation.morphWeights.extra=0]){const bad=structuredClone(raw);change(bad);let original:any,actual:any;try{old.ownNativeAnimationPoseObservation(bad,req,raw);}catch(e){original=e;}try{ownTransferredNativeAnimationPoseObservation(structuredClone(bad),req,raw);}catch(e){actual=e;}assert(original&&actual);assert.equal(actual.code,original.code);rejected++;}return{rejected,negativeZeroPreserved:true,partialExposure:false};
 }},
 {id:'real-bounded-client-fresh-private-json-before-resolution-error-never-decoded-public-request-mutable',async run(){const host=client(`require('readline').createInterface({input:process.stdin}).on('line',line=>{const c=JSON.parse(line).command;console.log(c.reject?'{"ok":false,"error":{"code":"TEST_REJECT","detail":"test"}}':'{"ok":true,"result":{"values":[-0,1]}}');});`);let decodes=0,privateArray:any;
  try{const a=await host.requestDecoded({},(value:any)=>{decodes++;privateArray=value.values;return Object.freeze({values:Object.freeze(value.values)});});assert(a.values===privateArray);assert(Object.is(a.values[0],-0));assert(Object.isFrozen(a.values));assert.equal(host.takeReplyFrame(a),undefined);
   const b=await host.request<any>({});assert(b.values!==privateArray);b.values[1]=2;assert.equal(a.values[1],1);await assert.rejects(host.requestDecoded({reject:true},()=>{decodes++;return{};}),{code:'TEST_REJECT'});assert.equal(decodes,1);const c=await host.requestDecoded({},v=>v);assert(c!==a);assert.equal(host.work.dispatchedRequests,4);
  }finally{await host.dispose();}assert.equal(host.residency.childProcesses,0);return{actualRequests:4,decodesOnErrors:0,capturedAlias:false,publicMutable:true};
 }},
 {id:'decoder-rejection-and-async-decoder-retire-child-and-reject-queued-work-without-resolution',async run(){let retired=0;
  for(const decode of [()=>{throw Object.assign(Error('invalid pose'),{code:'NATIVE_ANIMATION_POSE_INVALID'});},()=>Promise.resolve({}),()=>Promise.reject(Error('rejected async admission'))]){const host=client(`require('readline').createInterface({input:process.stdin}).on('line',()=>setTimeout(()=>console.log('{"ok":true,"result":{}}'),10));`);const first=assert.rejects(host.requestDecoded({},decode),{code:retired===0?'NATIVE_ANIMATION_POSE_INVALID':'NATIVE_CLIENT_DECODE'}),second=assert.rejects(host.request({}),{code:'NATIVE_CLIENT_DECODE'});await Promise.all([first,second,host.closed]);assert.equal(host.work.dispatchedRequests,1);assert.deepEqual(host.residency,{childProcesses:0,activeRequests:0,queuedRequests:0,queuedBytes:0,responseBufferBytes:0,timeoutHandles:0});await host.dispose();retired++;}return{retiredConnections:retired,queuedCommandsNeverDispatched:true,partialPoseAccepted:false,unhandledAsyncRejection:false};
 }},
 {id:'custom-request-port-remains-observed-and-caller-mutable-response-is-detached-before-owner-decoding',async run(){const host=client(`require('readline').createInterface({input:process.stdin}).on('line',()=>console.log('{"ok":true,"result":{"values":[-0,1]}}'));`),original=host.request.bind(host);let calls=0,raw:any;
  host.request=(async(...args:Parameters<typeof host.request>)=>{calls++;raw=await original(...args);return raw;}) as typeof host.request;
  try{const owned:any=await host.requestDecoded({},(value:any)=>Object.freeze({values:Object.freeze(value.values)}));assert.equal(calls,1);assert(owned.values!==raw.values);assert(!Object.isFrozen(raw.values));assert(Object.is(owned.values[0],-0));raw.values[1]=654;assert.equal(owned.values[1],1);return{actualOverrideCalls:calls,callerGraphDetached:true,callerRemainsMutable:true};}finally{await host.dispose();}
 }}
],['scripts/engine/check-r15-private-parsed-pose-ownership.ts','docs/design/R15-PRIVATE-PARSED-POSE-OWNERSHIP-CONTRACT.json','docs/design/R15-PRIVATE-PARSED-POSE-CUSTOM-CLIENT-ADDENDUM.json',source,'studio/runtime-host/adapters/native-runtime-client.ts','studio/runtime-host/native-project-session.ts',baselinePath,frozen,...frames],()=>[oracle]);
