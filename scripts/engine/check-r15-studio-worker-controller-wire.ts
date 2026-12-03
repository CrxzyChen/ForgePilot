import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Worker} from 'node:worker_threads';
import {build} from 'esbuild';
import {NativeRenderDecoder} from '../../studio/presentation/native-render-bridge.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const reference='artifacts/engine-functional/R15/studio-controller-number-wire-before/run-Wr43Yi/result.json',baseline=JSON.parse(readFileSync(reference,'utf8')),frames:string[]=baseline.cases[0].details.frames;
for(const path of frames)assert.equal(hashFile(path),baseline.hashes[path]);
mkdirSync('artifacts/engine-functional/r15-worker-controller-wire',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-worker-controller-wire/run-')),files:string[]=[];
let last:any,identity:any,expected:any;
await runEngineGate('R15','r15-render-animation/1','studio-worker-controller-wire','CONSTRUCTION',[
 {id:'actual-node-worker-fresh-buffer-transfer-detachment-complete-original32actor-patch-fields',async run(){
  const entry=join(output,'worker.ts');writeFileSync(entry,`import{parentPort,workerData}from'node:worker_threads';import{readFileSync}from'node:fs';
import{NativeRenderEncoder}from${JSON.stringify(resolve('studio/presentation/native-render-bridge.ts').replaceAll('\\','/'))};
import{packNativeControllerRenderPatch}from${JSON.stringify(resolve('studio/presentation/native-controller-render-transport.ts').replaceAll('\\','/'))};
for(const [index,path]of workerData.entries()){const frame=JSON.parse(readFileSync(path,'utf8')),packet=frame.payload.controller,source=structuredClone(packet),patch=packNativeControllerRenderPatch(new NativeRenderEncoder().encode(frame.payload));const id={session:packet.observation.session,revision:packet.observation.revision,tick:packet.observation.tick};
parentPort.postMessage({kind:'frame',index,patch,identity:id},[patch.controller.values]);
parentPort.postMessage({kind:'receipt',index,detachedBytes:patch.controller.values.byteLength,sourceUnchanged:JSON.stringify(packet)===JSON.stringify(source)});}parentPort.postMessage({kind:'done'});`);
  const script=join(output,'worker.mjs');await build({entryPoints:[entry],outfile:script,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});files.push(entry,script);
  const received:any[]=[];const worker=new Worker(script,{workerData:frames.map(f=>resolve(f))});let timer:ReturnType<typeof setTimeout>|undefined;
  try{await new Promise<void>((done,reject)=>{timer=setTimeout(()=>reject(Error('WORKER_TRANSFER_TIMEOUT')),30000);worker.on('error',reject);worker.on('exit',code=>{if(code)reject(Error('WORKER_TRANSFER_EXIT '+code))});worker.on('message',row=>{received.push(row);if(row.kind==='done')done()});});}finally{clearTimeout(timer);await worker.terminate();}
  const packets=received.filter(r=>r.kind==='frame'),receipts=received.filter(r=>r.kind==='receipt');assert.equal(packets.length,frames.length);assert.equal(receipts.length,frames.length);assert(receipts.every(r=>r.detachedBytes===0&&r.sourceUnchanged));
  for(const row of packets){const source=JSON.parse(readFileSync(frames[row.index]!,'utf8')),decoder=new NativeRenderDecoder();assert(row.patch.controller.values instanceof ArrayBuffer);decoder.apply(row.patch,row.identity);assert.deepEqual(decoder.payload,source.payload);last=row.patch;identity=row.identity;expected=decoder.payload;}
  return{actualWorker:true,frames:packets.length,actorsPerFrame:32,completeOriginalPayloads:true,transferredFreshBuffers:receipts.length,sourceUnchanged:true,sourceBufferDetachment:false};
 }},
 {id:'untrusted-worker-envelope-byte-budget-last-actor-pin-and-identity-reject-with-old-decoder-retained',run(){const decoder=new NativeRenderDecoder();decoder.apply(last,identity);const stable=decoder.payload;assert.deepEqual(stable,expected);let rejected=0;
  const mutations:Array<(p:any)=>void>=[p=>p.extra=true,p=>p.version='unknown',p=>delete p.patch,p=>delete p.controller,p=>p.patch.controller={},p=>p.controller.values=p.controller.values.slice(0,-1),p=>p.controller.values=new ArrayBuffer(963073),p=>p.controller.values=new SharedArrayBuffer(p.controller.values.byteLength),p=>structuredClone(p.controller.values,{transfer:[p.controller.values]}),p=>p.controller.observation.actors[31].committedTick++,p=>p.controller.observation.actors[31].morphBaseHash='a'.repeat(64),p=>new DataView(p.controller.values).setFloat64(p.controller.values.byteLength-8,NaN,true)];
  for(const [index,mutate]of mutations.entries()){const bad=structuredClone(last);mutate(bad);assert.throws(()=>decoder.apply(bad,identity),'mutation '+index);assert.equal(decoder.payload,stable);rejected++;}
  for(const pin of [{...identity,tick:identity.tick+1},{...identity,session:'session:other'},{...identity,revision:'wrong'}]){assert.throws(()=>decoder.apply(structuredClone(last),pin));assert.equal(decoder.payload,stable);rejected++;}
  return{rejected,oldPayloadRetained:true,fullSemanticAndIdentityAdmission:true};
 }}
],['scripts/engine/check-r15-studio-worker-controller-wire.ts','studio/presentation/native-controller-render-transport.ts','studio/presentation/native-controller-wire.ts','studio/presentation/native-render-bridge.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-animation-pose.ts','studio/workspace/runtime-session-worker.ts','studio/contracts/host-presentation.ts','studio/contracts/session-data.ts','studio/contracts/native-controller-wire.ts','docs/design/R15-STUDIO-WORKER-CONTROLLER-WIRE-CONTRACT.json','artifacts/engine-functional/R15/studio-worker-controller-wire-before/run-Pi6N5v/result.json',reference,...frames],()=>files);
