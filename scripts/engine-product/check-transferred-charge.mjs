import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { NativeRenderEncoder, NativeRenderDecoder, isTransferredNativeRenderData } from '../../studio/presentation/native-render-bridge.ts';
import { RuntimePublicationCharge } from '../../studio/electron/runtime-publication-charge.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-TRANSFERRED-CHARGE.json',spec=JSON.parse(readFileSync(contract,'utf8'));
const before=JSON.parse(readFileSync(spec.before,'utf8'));assert.equal(hashFile(before.snapshot),before.sha256);
const Old=(await import(pathToFileURL(before.snapshot).href)).RuntimePublicationCharge;
const out=mkdtempSync(resolve('artifacts/engine-product/N08/transferred-charge-check-'));
const dependencies=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
async function transfer(value){const{port1,port2}=new MessageChannel();try{const received=new Promise(resolve=>port2.once('message',resolve));port1.postMessage(value);return await received;}finally{port1.close();port2.close();}}
function fixture(tick=0){return{activeSceneId:'scene:charge',cameras:[],lights:[],resources:[],drawables:Array.from({length:1024},(_,i)=>({id:'drawable:'+i,visible:true,worldMatrix:[1,0,0,0,0,1,0,0,0,0,1,0,i,tick,0,1],asset:{id:'mesh:'+i%8,projectPath:'models/'+i%8+'.obj',sourceHash:'a'.repeat(64)}}))};}
function reads(run){const get=Object.getOwnPropertyDescriptor;let count=0;Object.getOwnPropertyDescriptor=(v,k)=>{if(isTransferredNativeRenderData(v))count++;return get(v,k);};try{return{result:run(),count};}finally{Object.getOwnPropertyDescriptor=get;}}
const outcome=run=>{try{return{value:run()};}catch(e){return{error:e.message};}};
await runEngineGate('N08','engine-product-development/1','transferred-charge','SAME_ACCOUNTING_WORKER_PROVENANCE_ONLY',[
  {id:'actual-worker-message-ownership-retains-exact-bytes-nodes-boundaries-and-cache-without-leaf-descriptors',async run(){
    const encoder=new NativeRenderEncoder(),decoder=new NativeRenderDecoder('native-worker-transfer/1');let oldReads=0,newReads=0;
    const results=[];
    for(let tick=0;tick<5;tick++){
      const raw=fixture(tick),wire=await transfer(encoder.encode(raw));decoder.apply(wire);const payload=decoder.payload;
      assert(isTransferredNativeRenderData(payload.drawables[0]));assert(!isTransferredNativeRenderData(raw.drawables[0]));
      const old=new Old(),current=new RuntimePublicationCharge(),a=reads(()=>old.measure(payload,4*1024*1024)),b=reads(()=>current.measure(payload,4*1024*1024));assert.deepEqual(b.result,a.result);assert(a.count>20000);assert.equal(b.count,0);oldReads+=a.count;newReads+=b.count;
      for(const limit of [a.result.bytes,a.result.bytes-1,0,4*1024*1024])assert.deepEqual(outcome(()=>current.measure(payload,limit)),outcome(()=>old.measure(payload,limit)));
      results.push({tick,...a.result,oldReads:a.count,newReads:b.count});
    }
    const path=join(out,'comparisons.json');writeFileSync(path,JSON.stringify(results,null,2));return{transfers:5,drawables:1024,oldReads,newReads,exactChargesAndVisited:true,comparisons:path};
  }},
  {id:'unregistered-clone-accessor-proxy-cycle-and-depth-keep-original-admission',async run(){
    const decoder=new NativeRenderDecoder('native-worker-transfer/1');decoder.apply(await transfer(new NativeRenderEncoder().encode(fixture())));
    const clone=structuredClone(decoder.payload);assert(!isTransferredNativeRenderData(clone.drawables[0]));
    const cycle={};cycle.self=cycle;let calls=0;const getter=Object.freeze({get child(){calls++;return 1;}});
    let deep={};for(let i=0;i<130;i++)deep={child:deep};
    const proxy=new Proxy({a:[1,2,3]},{getOwnPropertyDescriptor:Reflect.getOwnPropertyDescriptor});
    for(const value of [clone,getter,cycle,deep,proxy])for(const limit of [1024,4*1024*1024])assert.deepEqual(outcome(()=>new RuntimePublicationCharge().measure(value,limit)),outcome(()=>new Old().measure(value,limit)));
    assert.equal(calls,0);return{callerGetterCalls:0,originalOutcomes:true,cloneCannotForgeProof:true};
  }},
], [...Object.keys(dependencies.metafile.inputs),contract,spec.before,before.snapshot],()=>[join(out,'comparisons.json')]);
