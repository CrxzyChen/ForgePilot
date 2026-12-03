/** Exact resource selection plus actual private transferred ownership work. */
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createViewportResourceTargets } from '../../studio/electron/renderer/viewport-resource-targets.ts';
import { createRuntimeRenderPayloadOwner, isPrivateRuntimeRenderData } from '../../studio/workspace/native-runtime-publication.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-VIEWPORT-OWNED-RESOURCE-TARGETS.json';
const frozen=JSON.parse(readFileSync(JSON.parse(readFileSync(contract,'utf8')).before,'utf8'));
assert.equal(hashFile(frozen.snapshot),frozen.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/viewport-owned-targets-')),oracle=join(out,'before.mjs');
const compiled=await build({stdin:{contents:readFileSync(frozen.snapshot,'utf8'),loader:'ts',resolveDir:resolve(dirname(frozen.source))},bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
writeFileSync(oracle,compiled.outputFiles[0].contents);
const old=await import(pathToFileURL(oracle).href);
const dependencies=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
function fixture(tick=1){return{protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId:'session:targets',generation:1,sequence:tick,tick,payload:{activeSceneId:'scene:targets',cameras:[],lights:[],resources:[],drawables:Array.from({length:1024},(_,i)=>({id:'drawable:'+i,visible:i%11!==0,asset:{id:'resource:'+i%64,projectPath:'models/'+i%64+(i%3===0?'.OBJ':'.GLB'),sourceHash:'source'},animation:i%4===0?{schemaVersion:'1.0.0',sourcePath:'animation/clip.json',descriptorPath:'animation/rig.json',skinId:'skin:one',state:{positionTick:tick,instanceId:'actor:'+i}}:undefined}))}};}
async function transfer(value){const{port1,port2}=new MessageChannel();try{const received=new Promise(resolve=>port2.once('message',resolve));port1.postMessage(value);return await received;}finally{port1.close();port2.close();}}
function visits(run){const own=Reflect.ownKeys;let count=0;Reflect.ownKeys=value=>{count++;return own(value);};try{return{value:run(),count};}finally{Reflect.ownKeys=own;}}
await runEngineGate('N08','engine-product-development/1','viewport-owned-targets','OWNED_RECEIVER_REUSE_NOT_FRAME_QUALIFICATION',[
  {id:'actual-message-channel1024-replacement-graphs-zero-redundant-ownership-scans-exact-original-targets',async run(){
    const own=createRuntimeRenderPayloadOwner('message-port-transfer/1'),select=createViewportResourceTargets(),before=old.createViewportResourceTargets();let oldVisits=0,newVisits=0;
    for(let tick=1;tick<=10;tick++){
      const sender=fixture(tick),received=await transfer(sender);assert(!Object.isFrozen(sender.payload));own(received.payload);assert(isPrivateRuntimeRenderData(received.payload.drawables));assert(!isPrivateRuntimeRenderData(sender.payload.drawables));
      const expected=visits(()=>before(received,true,'root:a')),actual=visits(()=>select(received,true,'root:a'));assert.deepEqual(actual.value,expected.value);assert(expected.count>1024);assert.equal(actual.count,0);oldVisits+=expected.count;newVisits+=actual.count;
      assert.equal(select({...received,tick:tick+1},true,'root:a'),actual.value);
      sender.payload.drawables[1].asset.projectPath='models/mutated.obj';assert.equal(select(received,true,'root:a'),actual.value);
      for(const[visible,root,generation]of[[false,'root:a',1],[true,'root:a',1],[true,'root:b',1],[true,'root:b',2]])assert.deepEqual(select({...received,generation},visible,root),before({...received,generation},visible,root));
    }
    return{transfers:10,drawables:1024,oldOwnKeyVisits:oldVisits,newOwnKeyVisits:newVisits,exactStrings:true,invalidationPreserved:true};
  }},
  {id:'unregistered-copies-mutable-shallow-frozen-and-accessor-values-retain-original-selection',async run(){
    const own=createRuntimeRenderPayloadOwner('message-port-transfer/1'),privateFrame=await transfer(fixture());own(privateFrame.payload);
    const clone=structuredClone(privateFrame);assert(!isPrivateRuntimeRenderData(clone.payload.drawables));const unregistered=visits(()=>createViewportResourceTargets()(clone,true));assert(unregistered.count===0); // Mutable array fails frozenData immediately, never acquires private proof.
    const select=createViewportResourceTargets(),before=old.createViewportResourceTargets();let comparisons=0;
    for(const mode of ['mutable','shallow','accessor']){
      const frame=fixture();if(mode==='shallow')Object.freeze(frame.payload.drawables);
      let reads=0;if(mode==='accessor'){const item=frame.payload.drawables[1],asset=item.asset;Object.defineProperty(item,'asset',{enumerable:true,get(){reads++;return asset;}});Object.freeze(item);Object.freeze(frame.payload.drawables);}
      assert(!isPrivateRuntimeRenderData(frame.payload.drawables));assert.deepEqual(select(frame,true),before(frame,true));comparisons++;
      frame.payload.drawables[1].asset.projectPath='models/changed.obj';assert.deepEqual(select(frame,true),before(frame,true));comparisons++;
      if(mode==='accessor')assert(reads>0);
    }
    const bad=await transfer(fixture());bad.payload.drawables[4].asset.id='resource:invalid-unique';bad.payload.drawables[4].animation.invalid=BigInt(1);own(bad.payload);assert.throws(()=>select(bad,true),TypeError);assert.throws(()=>before(bad,true),TypeError);assert.deepEqual(select(privateFrame,true),before(privateFrame,true));
    return{comparisons,clonesCannotForgeOwnership:true,originalErrorAndRecovery:true};
  }},
], [...Object.keys(dependencies.metafile.inputs),...Object.keys(compiled.metafile.inputs).filter(p=>p!=='<stdin>'),contract,frozen.snapshot],()=>[oracle]);
