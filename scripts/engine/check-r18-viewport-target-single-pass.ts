import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createViewportResourceTargets } from '../../studio/electron/renderer/viewport-resource-targets.ts';
import { frozenData } from '../../studio/resource-validation/native-immutable-data.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const contractPath = 'docs/testing/R18-VIEWPORT-TARGET-SINGLE-PASS-v1.json';
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
assert.equal(hashFile(contract.before.path), contract.before.sha256);
const base = resolve('artifacts/engine-functional/r18-viewport-target-single-pass'); mkdirSync(base, {recursive:true});
const out = mkdtempSync(join(base, 'oracle-')), oraclePath = join(out, 'original.mjs');
const oracleBuild = await build({stdin:{contents:readFileSync(contract.before.path,'utf8'),resolveDir:dirname(contract.source),loader:'ts'},
  bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
writeFileSync(oraclePath, oracleBuild.outputFiles![0]!.contents);
const original = await import(pathToFileURL(oraclePath).href) as {createViewportResourceTargets: typeof createViewportResourceTargets};
function freeze<T>(value:T):T {
  if(value && typeof value==='object'){for(const v of Object.values(value))freeze(v);Object.freeze(value);}return value;
}
function fixture(tick=1):RuntimeRenderSnapshot {
  return {protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId:'session:selection',generation:1,sequence:tick,tick,
    payload:{activeSceneId:'scene:selection',cameras:[],lights:[],resources:[],
      drawables:Array.from({length:1024},(_,i)=>({id:`drawable:${i}`,visible:i%11!==0,
        asset:i%7===0?undefined:{id:`resource:${i%64}`,projectPath:`models/${i%64}.${i%3===0?'OBJ':'GLB'}`,sourceHash:'source',derivedHash:i%5===0?undefined:'derived'},
        animation:i%4===0?{schemaVersion:'1.0.0',sourcePath:'animation/clip.json',descriptorPath:'animation/rig.json',skinId:'skin:one',
          state:{positionTick:tick,instanceId:`actor:${i}`}}:undefined}))}} as unknown as RuntimeRenderSnapshot;
}
function scans(value:RuntimeRenderSnapshot, run:()=>unknown) {
  const rows=value.payload.drawables; assert(frozenData(rows));
  const filter=Object.getOwnPropertyDescriptor(Array.prototype,'filter')!;
  const iterator=Object.getOwnPropertyDescriptor(Array.prototype,Symbol.iterator)!;
  let visits=0,filters=0,iterations=0;
  Object.defineProperty(Array.prototype,'filter',{...filter,value:function(this:unknown[],...args:unknown[]){
    if(this===rows){filters++;visits+=this.length;}return Reflect.apply(filter.value,this,args);
  }});
  Object.defineProperty(Array.prototype,Symbol.iterator,{...iterator,value:function*(this:unknown[]){
    if(this===rows){iterations++;for(const value of Reflect.apply(iterator.value,this,[]) as Iterable<unknown>){visits++;yield value;}}
    else yield* Reflect.apply(iterator.value,this,[]) as Iterable<unknown>;
  }});
  try{run();return{visits,filters,iterations};}finally{Object.defineProperty(Array.prototype,'filter',filter);Object.defineProperty(Array.prototype,Symbol.iterator,iterator);}
}
const dependencies=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R18','r18-viewport-target-single-pass/1','viewport-target-single-pass',process.argv.includes('--baseline')?'FAILURE_BASELINE':'SINGLE_PASS_SELECTION_NOT_MEMORY_OR_FRAME_QUALIFICATION',[
  {id:'immutable-replacement1024-drawables-one-traversal-and-no-intermediate-filters',run(){
    const select=createViewportResourceTargets(), old=original.createViewportResourceTargets();
    let counts;
    for(let tick=1;tick<=10;tick++){
      const value=freeze(fixture(tick)), expected=old(value,true);
      let actual: ReturnType<ReturnType<typeof createViewportResourceTargets>> | undefined;
      counts=scans(value,()=>{actual=select(value,true);});
      assert.deepEqual(actual,expected);assert.equal(counts.visits,1024,JSON.stringify(counts));assert.equal(counts.filters,0);
      assert.deepEqual(scans(value,()=>assert.equal(select({...value,tick:tick+1},true),actual)),{visits:0,filters:0,iterations:0});
    }
    return{replacementFrames:10,drawables:1024,...counts};
  }},
  {id:'saved-original-string-oracle-mutable-frozen-invalidation-and-failure-recovery',run(){
    const select=createViewportResourceTargets(), old=original.createViewportResourceTargets();let comparisons=0;
    for(const immutable of [false,true])for(let tick=1;tick<=12;tick++){
      const raw=fixture(tick);const value=immutable?freeze(raw):raw;
      for(const visible of [true,false,true])for(const project of ['project:a','project:b']){
        const next: RuntimeRenderSnapshot={...value,sessionId:tick%2?'session:a':'session:b',generation:tick%3};
        assert.deepEqual(select(next,visible,project),old(next,visible,project));comparisons++;
      }
    }
    const bad=fixture();Object.assign(bad.payload.drawables[4]!.asset!,{id:'resource:invalid-unique'});
    Object.assign(bad.payload.drawables[4]!.animation!,{invalid:BigInt(1)});freeze(bad);
    assert.throws(()=>select(bad,true),TypeError);assert.throws(()=>old(bad,true),TypeError);
    const good=freeze(fixture());assert.deepEqual(select(good,true),old(good,true));
    return{exactSerializedComparisons:comparisons,originalErrorPropagation:true};
  }},
], [...Object.keys(dependencies.metafile!.inputs),...Object.keys(oracleBuild.metafile!.inputs).filter(p=>p!=='<stdin>'),contractPath,contract.before.path], () => [oraclePath]);
