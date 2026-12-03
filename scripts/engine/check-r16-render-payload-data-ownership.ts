import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { runEngineGate } from './evidence.ts';

type Payload=RuntimeRenderSnapshot['payload'];
const base=resolve('artifacts/engine-functional/r16-render-payload-data-ownership');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),bundle=join(out,'owner.mjs');
const built=await build({entryPoints:['studio/workspace/native-runtime-publication.ts'],outfile:bundle,bundle:true,platform:'node',format:'esm',metafile:true,logLevel:'silent'});
const api:typeof import('../../studio/workspace/native-runtime-publication.ts')=await import(pathToFileURL(bundle).href);
const empty=():Payload=>({activeSceneId:'scene:a',cameras:[],drawables:[],lights:[],resources:[]});
const freeze=<T>(value:T):T=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;};
await runEngineGate('R16','r16-render-payload-data-ownership/1','render-payload-data-ownership',process.argv.includes('--baseline')?'BASELINE':'IMMUTABLE_DATA_OWNERSHIP_NOT_RSS',[
  {id:'frozen-root-accessor-is-captured-once-and-prior-output-stable',run(){
    let scene:Payload['activeSceneId']='scene:a',reads=0;const fields=freeze(empty());
    const caller=Object.freeze({...fields,get activeSceneId(){reads++;return scene;}});
    const own=api.createRuntimeRenderPayloadOwner(),first=own(caller);assert.equal(reads,1);
    scene='scene:b';assert.equal(first.activeSceneId,'scene:a');assert.equal(reads,1);
    const next=own(caller);assert.equal(next.activeSceneId,'scene:b');assert.equal(first.activeSceneId,'scene:a');assert.equal(reads,2);
    assert(Object.hasOwn(Object.getOwnPropertyDescriptor(first,'activeSceneId')!,'value'));
    assert.notEqual(first,caller);assert.equal(own(first),first);return {copies:2,getterReads:reads,priorStable:true};
  }},
  {id:'nested-frozen-resource-accessor-does-not-become-stale-owned-cache',run(){
    let path='assets/a.png',reads=0;
    const resource=Object.freeze({id:'image:a' as const,kind:'image' as const,sourceHash:'a'.repeat(64),get projectPath(){reads++;return path;}});
    const caller=Object.freeze({...freeze(empty()),resources:Object.freeze([resource])});
    const own=api.createRuntimeRenderPayloadOwner(),first=own(caller);path='assets/b.png';
    assert.equal(first.resources[0]!.projectPath,'assets/a.png');const next=own(caller);
    assert.equal(next.resources[0]!.projectPath,'assets/b.png');assert.equal(reads,2);
    assert.notEqual(first.resources,caller.resources);assert(Object.isFrozen(first.resources[0]));return {reads,nestedDetached:true};
  }},
  {id:'hidden-and-symbol-mutable-references-not-shared-through-frozen-shell',run(){
    const symbol=Symbol('hidden');let variants=0;
    for(const kind of ['hidden','symbol','array']){
      const caller=empty(),hidden={value:1};
      if(kind==='hidden')Object.defineProperty(caller,'hidden',{value:hidden});
      if(kind==='symbol')Object.defineProperty(caller,symbol,{value:hidden,enumerable:true});
      if(kind==='array')Object.defineProperty(caller.resources,'hidden',{value:hidden});
      freeze(caller);const result=api.createRuntimeRenderPayloadOwner()(caller);
      if(kind==='array'){assert(!Object.hasOwn(result.resources,'hidden'));assert.notEqual(result.resources,caller.resources);}
      else {assert(!Object.hasOwn(result,kind==='symbol'?symbol:'hidden'));assert.notEqual(result,caller);}
      assert(Object.isFrozen(result));variants++;
    }
    return {variants,unpublishedReferencesExcluded:true};
  }},
  {id:'plain-deep-frozen-and-owned-data-retain-constant-time-identity',run(){
    const caller=freeze(empty()),own=api.createRuntimeRenderPayloadOwner();assert.equal(own(caller),caller);
    const mutable=empty(),owned=own(mutable);assert.notEqual(owned,mutable);assert(!Object.isFrozen(mutable));
    // eslint-disable-next-line typescript/unbound-method -- Preserve the intrinsic around a synchronous traversal counter.
    const keys=Reflect.ownKeys;let traversals=0;Reflect.ownKeys=(value)=>{traversals++;return keys(value);};
    try{for(let i=0;i<600;i++){assert.equal(own(caller),caller);assert.equal(own(owned),owned);}}finally{Reflect.ownKeys=keys;}
    assert.equal(traversals,0);return {reuses:1200,traversals};
  }},
  {id:'getter-capture-order-and-throwing-copy-cleanup-preserved',run(){
    const events:string[]=[];const caller=empty() as {-readonly [K in keyof Payload]:Payload[K]};
    Object.defineProperty(caller,'activeSceneId',{enumerable:true,get(){events.push('scene');caller.resources=[];return 'scene:a';}});
    Object.defineProperty(caller,'cameras',{enumerable:true,get(){events.push('cameras');return [];}});
    const own=api.createRuntimeRenderPayloadOwner();assert.deepEqual(own(caller),empty());assert.deepEqual(events,['scene','cameras']);
    const bad=empty();Object.defineProperty(bad,'resources',{enumerable:true,get(){throw Error('CONTROLLED_GETTER_FAILURE');}});Object.freeze(bad);
    assert.throws(()=>own(bad),/CONTROLLED_GETTER_FAILURE/);assert.deepEqual(own(empty()),empty());
    const cyclic=empty();Object.assign(cyclic,{cycle:cyclic});assert.throws(()=>own(cyclic),/RUNTIME_RENDER_TRANSPORT_CYCLE/);assert.deepEqual(own(empty()),empty());
    return {events,failedCopies:2,recovery:true};
  }},
  {id:'frozen-sparse-array-shape-remains-unchanged',run(){
    const caller=empty();
    // eslint-disable-next-line unicorn/no-new-array -- This case deliberately verifies sparse holes, not undefined elements.
    const resources=new Array<Payload['resources'][number]>(3);Object.freeze(resources);
    const value=Object.freeze({...freeze(caller),resources}),own=api.createRuntimeRenderPayloadOwner();
    const result=own(value);assert.equal(result,value);assert.equal(result.resources.length,3);assert(!Object.hasOwn(result.resources,'0'));return {length:3,holes:3};
  }},
],[process.argv[1]!,'docs/testing/R16-RENDER-PAYLOAD-DATA-OWNERSHIP.json',...Object.keys(built.metafile.inputs),'package-lock.json'],()=>[bundle]);
