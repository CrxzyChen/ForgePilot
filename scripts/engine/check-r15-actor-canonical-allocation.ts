import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {selectedAnimationActors} from '../../studio/presentation/selected-animation-actors.ts';
import type {RuntimeDrawableProjection} from '../../studio/contracts/runtime-session-protocol.ts';
import {hashFile,runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-ACTOR-CANONICAL-ALLOCATION-CONTRACT.json' with {type:'json'};

assert.equal(hashFile(contract.before),contract.beforeSha256);
mkdirSync('artifacts/engine-functional/r15-actor-canonical-reference',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-actor-canonical-reference/run-'));
const bundle=join(output,'original.mjs');
const deps=buildSync({stdin:{contents:readFileSync(contract.before,'utf8'),resolveDir:resolve('studio/presentation'),sourcefile:'selected-animation-actors-before.ts',loader:'ts'},outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});
const original=(await import(pathToFileURL(bundle).href)).selectedAnimationActors as typeof selectedAnimationActors;
const root='artifacts/engine-functional/r15-studio-frame-after/run-gYPZMu/rep-1';
const snapshots=Array.from({length:600},(_,i)=>join(root,'sdk-'+(i+121)+'.json'));
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const base=read(snapshots[0]).payload.drawables as RuntimeDrawableProjection[];
const call=(fn:typeof selectedAnimationActors,rows:RuntimeDrawableProjection[],camera=[0,0,0])=>{
  try{return{value:fn(rows,camera,150,'canonical-equivalence')}}
  catch(error){return{error:{name:(error as Error).name,message:(error as Error).message}};}
};
await runEngineGate('R15','r15-render-animation/1','actor-canonical-allocation','EXACT_ORIGINAL_EQUIVALENCE_AND_WORK_NOT_FRAME_QUALIFICATION',[
  {id:'original600-source-ticks-full640-drawables-byte-identical-actor-revisions',run(){
    for(const [i,path]of snapshots.entries()){
      const rows=read(path).payload.drawables;assert.equal(rows.length,640);
      const before=JSON.stringify(rows),camera=[i%3,2,-40];
      const expected=original(rows,camera,i+121,'same-session');
      assert.equal(expected.length,32);
      assert.deepEqual(selectedAnimationActors(rows,camera,i+121,'same-session'),expected);
      assert.equal(JSON.stringify(rows),before);
    }
    return{sourceTicks:600,drawablesPerTick:640,actorRevisionsCompared:19200,errors:0};
  }},
  {id:'ordering-escaped-keys-dirty-clock-invalid-bindings-duplicates-and-getter-order',run(){
    const animated=base.filter(row=>row.animation);
    // Deliberately malformed protocol inputs exercise the original runtime validator.
    // oxlint-disable-next-line typescript/no-explicit-any
    const changes:Array<(rows:any[])=>void>=[
      rows=>rows.reverse(),rows=>rows[0].visible=false,rows=>rows.splice(0,4),
      rows=>rows[1].id=rows[0].id,
      rows=>rows[0].animation.state.anchorTick++,
      rows=>rows[0].animation.state.speed.numerator=0,
      rows=>rows[0].animation.state.speed.denominator=0,
      rows=>rows[0].animation.state.positionTick=NaN,
      rows=>rows[0].animation.state.positionTick=Infinity,
      rows=>rows[0].animation.state.extra=1,
      rows=>rows[0].animation.sourceHash='bad',
      rows=>rows[0].asset=undefined,
      rows=>rows[0].rootMotion={},rows=>rows[0].constraints={},
      rows=>rows[0].animation.schemaVersion='1.8.0',
      rows=>rows.forEach(r=>{r.animation.state.positionTick=-0;r.animation.state.playing=false;}),
      rows=>rows.forEach(r=>{r.animation.state=Object.fromEntries(Object.entries(r.animation.state).reverse());}),
      rows=>rows[0].asset.id=JSON.parse('{"z":1,"__proto__":{"a":2},"2":3,"1":4,"escaped\\\"":"中\\n文"}'),
    ];
    for(const mutate of changes){const rows=structuredClone(animated);mutate(rows);assert.deepEqual(call(selectedAnimationActors,rows),call(original,rows));}
    for(const camera of [[NaN,0,0],[Infinity,0,0],[-0,1,20],[]])assert.deepEqual(call(selectedAnimationActors,animated,camera),call(original,animated,camera));
    const trace=(fn:typeof selectedAnimationActors,throwOnLast:boolean)=>{
      const rows=structuredClone(animated);const events:string[]=[];
      const unusual=Object.create(null);
      for(const key of ['z','__proto__','a'])Object.defineProperty(unusual,key,{enumerable:true,get(){events.push(key);if(throwOnLast&&key==='z')throw Error('canonical getter failure');return key;}});
      (rows[0].asset as unknown as {id:unknown}).id=unusual;
      return{result:call(fn,rows),events};
    };
    for(const throwing of [false,true])assert.deepEqual(trace(selectedAnimationActors,throwing),trace(original,throwing));
    return{mutations:changes.length,cameraVariants:4,getterVariants:2,originalExceptionsPreserved:true};
  }},
  {id:'full-frame-eliminates-sorted-key-pair-arrays-without-retained-cache',run(){
    const count=(fn:typeof selectedAnimationActors)=>{
      const previous=Object.fromEntries;let calls=0,pairs=0;
      Object.fromEntries=(function(entries:Iterable<readonly [PropertyKey,unknown]>){const rows=[...entries];calls++;pairs+=rows.length;return previous(rows);}) as typeof Object.fromEntries;
      try{return{actors:fn(base,[0,0,-40],150,'allocation-work'),calls,pairs};}
      finally{Object.fromEntries=previous;}
    };
    const before=count(original),after=count(selectedAnimationActors);
    assert.deepEqual(after.actors,before.actors);assert.equal(before.calls,256);assert.equal(before.pairs,1536);
    assert.equal(after.calls,0);assert.equal(after.pairs,0);
    return{before:{fromEntries:before.calls,keyValuePairs:before.pairs},after:{fromEntries:after.calls,keyValuePairs:after.pairs},retainedCache:'NONE',qualification:'NOT_RUN'};
  }},
],['scripts/engine/check-r15-actor-canonical-allocation.ts','docs/design/R15-ACTOR-CANONICAL-ALLOCATION-CONTRACT.json',contract.source,contract.before,...snapshots,...Object.keys(deps.metafile!.inputs).filter(p=>p!=='studio/presentation/selected-animation-actors-before.ts')],()=>[bundle]);
