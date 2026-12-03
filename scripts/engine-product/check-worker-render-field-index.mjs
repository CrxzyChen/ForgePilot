import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {NativeRenderEncoder,NativeRenderDecoder} from '../../studio/presentation/native-render-bridge.ts';
import {NativeWorkerRenderFieldEncoder,NativeWorkerRenderFieldDecoder} from '../../studio/presentation/native-worker-render-fields.ts';
import {runEngineGate} from '../engine/evidence.ts';
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','worker-render-field-index','INCREMENTAL_RECEIVER_INDEX_NOT_PERFORMANCE_QUALIFICATION',[
  {id:'128updates-among1000-no-prior-array-enumeration-failure-atomic-and-removal',run(){
    const leaf=Object.freeze({label:'shared'}),rows=Array.from({length:1000},(_,i)=>Object.freeze({id:'drawable:'+i,leaf,x:0}));
    const payload=drawables=>Object.freeze({activeSceneId:'scene:index',cameras:[],drawables:Object.freeze(drawables),lights:[],resources:[]});
    const identity={session:'session:index',revision:'revision',tick:0};
    const render=new NativeRenderEncoder(),sender=new NativeWorkerRenderFieldEncoder(),fields=new NativeWorkerRenderFieldDecoder(),decoder=new NativeRenderDecoder();
    const packet=p=>structuredClone(sender.encode(render.encode(p),identity));
    const accept=p=>{const expanded=fields.expand(p,decoder.payload,identity);decoder.apply(expanded,identity);fields.commit(p,expanded);};
    accept(packet(payload(rows)));assert.deepEqual(fields.work,{entries:1000,indexWrites:1000,serial:1});
    const changed=payload(rows.map((r,i)=>i<128?Object.freeze({...r,x:1}):r)),next=packet(changed);
    assert.equal(next.updates.drawables.length,128);
    const prior=decoder.payload,guarded={...prior,drawables:new Proxy(prior.drawables,{get(target,key,receiver){if(key==='map'||key===Symbol.iterator)throw Error('UNEXPECTED_FULL_BASELINE_SCAN');return Reflect.get(target,key,receiver);}})};
    const before=fields.work,bad=structuredClone(next);bad.delivery.cameras.order=['camera:missing'];
    const invalid=fields.expand(bad,guarded,identity);assert.throws(()=>decoder.apply(invalid,identity));assert.equal(decoder.payload,prior);assert.deepEqual(fields.work,before);
    const expanded=fields.expand(next,guarded,identity);decoder.apply(expanded,identity);fields.commit(next,expanded);
    assert.deepEqual(decoder.payload,changed);assert.deepEqual(fields.work,{entries:1000,indexWrites:1128,serial:2});
    for(let i=0;i<128;i++)assert.equal(decoder.payload.drawables[i].leaf,prior.drawables[i].leaf);
    accept(packet(payload(changed.drawables.slice(128))));assert.deepEqual(fields.work,{entries:872,indexWrites:1128,serial:3});
    fields.clear();decoder.apply(null);assert.deepEqual(fields.work,{entries:0,indexWrites:0,serial:0});
    return{baselineEntries:1000,changedEntries:128,indexWritesForUpdate:128,priorArrayEnumeration:0,failureAtomic:true,remainingAfterRemoval:872,clearEntries:0};
  }},
], [...Object.keys(deps.metafile.inputs),'docs/development/contracts/N08-WORKER-RENDER-FIELD-INDEX.json','artifacts/engine-product/N08/worker-render-fields-index-before-q4sf0m49/result.json']);
