import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate} from '../engine/evidence.ts';
import {createReceiverScopes,instrumentPatchScopes} from './patch-inner-scopes.mjs';
const source=resolve('studio/presentation/native-render-bridge.ts'),text=readFileSync(source,'utf8'),out=mkdtempSync(resolve('artifacts/engine-product/N08/patch-inner-parity-')),files=[],apis=[],inputs=new Set([source,import.meta.filename,'scripts/engine-product/patch-inner-scopes.mjs','scripts/engine-product/receiver-native-scopes.mjs','docs/development/contracts/N08-PATCH-INNER-SCOPES.json']);
for(const instrumented of [false,true]){
 const outfile=join(out,instrumented?'observed.mjs':'original.mjs');
 const r=await build({stdin:{contents:instrumented?instrumentPatchScopes('native-render-bridge.ts',text).code:text,loader:'ts',resolveDir:dirname(source)},bundle:true,platform:'node',format:'esm',packages:'external',outfile,metafile:true,logLevel:'silent'});
 for(const p of Object.keys(r.metafile.inputs))if(p!=='<stdin>')inputs.add(p);
 files.push(outfile);apis.push(await import(pathToFileURL(outfile).href));
}
const empty=()=>({changed:[]}),patch=drawables=>({activeSceneId:'scene',cameras:empty(),drawables,lights:empty(),resources:empty()}),identity={session:'parity',revision:'r',tick:2};
await runEngineGate('N08','engine-product-development/1','patch-inner-parity','DIAGNOSTIC_VALUES_REFERENCES_ORDER_AND_ERRORS',[
 {id:'stable-reordered-duplicate-and-empty-collections',run(){
  let comparisons=0;
  for(const count of [0,1,32,128])for(const mode of ['unchanged','changed','duplicate','reorder','remove']){
   const results=apis.map(api=>{
    const original=Array.from({length:count},(_,i)=>Object.freeze({id:'item'+i,n:i,leaf:Object.freeze({n:-0})}));
    const base={activeSceneId:'scene',cameras:[],drawables:original,lights:[],resources:[]};
    const changed=count&&mode!=='unchanged'?[{id:'item0',n:9}]:[];
    if(count&&mode==='duplicate')changed.push({id:'item0',n:10});
    const delta={changed,...(mode==='reorder'?{order:original.map(v=>v.id).reverse()}:mode==='remove'?{order:[]}:{} )};
    const owned=[];globalThis.__n08ReceiverScopes=createReceiverScopes();globalThis.__n08ReceiverScopes.begin();
    const value=api.applyNativeRenderPatchWithOwner(base,patch(delta),identity,v=>{owned.push(v.id);return Object.freeze(v);});
    const scopes=globalThis.__n08ReceiverScopes.end();assert(!scopes.overflow);
    if(mode==='unchanged')assert.equal(value.drawables,original);
    else if(!delta.order)for(let i=1;i<count;i++)assert.equal(value.drawables[i],original[i]);
    assert(Object.isFrozen(value));assert(Object.isFrozen(value.drawables)||value.drawables===original);
    return{value,owned};
   });assert.deepEqual(results[0],results[1]);comparisons++;
  }
  delete globalThis.__n08ReceiverScopes;return{comparisons,unchangedAndUnmodifiedReferences:true,changedOwnershipOrder:true};
 }},
 {id:'same-throw-and-base-preservation',run(){
  const error=Error('owner-original');let failures=0;
  for(const api of apis){
   const base={activeSceneId:'scene',cameras:[],drawables:[Object.freeze({id:'a',n:1})],lights:[],resources:[]},copy=structuredClone(base);
   globalThis.__n08ReceiverScopes=createReceiverScopes();globalThis.__n08ReceiverScopes.begin();
   assert.throws(()=>api.applyNativeRenderPatchWithOwner(base,patch({changed:[{id:'a',n:2}]}),identity,()=>{throw error;}),e=>e===error);failures++;
   assert.throws(()=>api.applyNativeRenderPatchWithOwner(base,patch({changed:[],order:['missing']}),identity,Object.freeze),/Missing native render entry/);failures++;
   assert.deepEqual(base,copy);const rows=globalThis.__n08ReceiverScopes.end();assert(!rows.overflow);
  }
  delete globalThis.__n08ReceiverScopes;return{failures,originalExceptionIdentity:true,basePreserved:true};
 }},
], [...inputs],()=>files);
