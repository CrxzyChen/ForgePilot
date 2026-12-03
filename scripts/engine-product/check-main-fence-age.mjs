import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate} from '../engine/evidence.ts';
import {createViewportPresentationOwner} from '../../studio/electron/renderer/viewport-presentation-scheduler.ts';
const source=resolve('studio/electron/renderer/webgl3d-renderer.ts');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/main-fence-age-unit-')),bundle=join(out,'renderer.mjs');
// Test-only exports expose the actual maps; the helper itself is unmodified.
await build({stdin:{contents:readFileSync(source,'utf8')+'\nexport {drawCompletions,pendingPresentations};',resolveDir:dirname(source),loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'silent'});
const renderer=await import(pathToFileURL(bundle).href);
await runEngineGate('N08','engine-product-development/1','main-fence-age','BOUNDED_MAIN_FENCE_AGE_NOT_PERFORMANCE',[
 {id:'age-only-for-same-owner-main-frame-with-no-animation-and-no-gpu-calls',run(){
  const canvas={},owner={},clock=globalThis.performance;let now=100;
  globalThis.performance={now:()=>now};
  try{
   assert.equal(renderer.webGlPreparationDelay(canvas,owner),4);
   renderer.drawCompletions.set(canvas,{input:{presentationOwner:owner},submittedAt:100,fence:new Proxy({},{get(){throw Error('unexpected GPU access');}})});
   for(const [time,delay]of [[100,4],[101,3],[103.5,.5],[104,0],[6000,0],[99,4]]){now=time;assert.equal(renderer.webGlPreparationDelay(canvas,owner),delay);}
   assert.equal(renderer.webGlPreparationDelay(canvas,{}),4);now=200;
   renderer.pendingPresentations.set(canvas,{});assert.equal(renderer.webGlPreparationDelay(canvas,owner),4);
   renderer.pendingPresentations.delete(canvas);assert.equal(renderer.webGlPreparationDelay(canvas,owner),0);
   renderer.drawCompletions.delete(canvas);assert.equal(renderer.webGlPreparationDelay(canvas,owner),4);
  }finally{globalThis.performance=clock;}
  return{ageCases:6,wrongOwner:true,animationFallback:true,gpuCalls:0};
 }},
 {id:'second-delay-bounded-latest-owner-two-attempts-cancel-and-error',run(){
  for(const [requested,expected]of [[0,0],[2,2],[-4,0],[9,4],[NaN,4],[Infinity,4],[undefined,4],['throw',null]]){
   const frames=new Map(),tasks=new Map(),delays=[],errors=[];let id=0,draws=0,prepares=0,delayCalls=0;
   const owner=createViewportPresentationOwner({frame:f=>{frames.set(++id,f);return id;},cancelFrame:i=>frames.delete(i),task:(f,d)=>{tasks.set(++id,f);delays.push(d);return id;},cancelTask:i=>tasks.delete(i)});
   const callbacks={draw(){draws++;},needsFrame:()=>true,canPrepare:()=>true,prepare(){prepares++;return 'pending';},failed:e=>errors.push(e)};
   const release=owner.install({...callbacks,preparationDelay(){throw Error('stale owner');}});
   owner.requestPreparation();assert.deepEqual(delays,[0]);
   owner.install({...callbacks,preparationDelay(){delayCalls++;if(requested==='throw')throw Error('delay failure');return requested;}});release();
   const fire=()=>{const [key,f]=tasks.entries().next().value;tasks.delete(key);f();};fire();
   assert.equal(delayCalls,1);assert.equal(draws,0);
   if(requested==='throw'){assert.equal(errors.length,1);assert.match(errors[0].message,/delay failure/);assert.equal(tasks.size,0);}
   else{assert.deepEqual(delays,[0,expected]);fire();assert.equal(prepares,2);assert.equal(tasks.size,0);for(let i=0;i<20;i++)owner.requestPreparation();assert.equal(tasks.size,0);assert.deepEqual(errors,[]);}
   const stale=[...frames.values()];owner.dispose();stale.forEach(f=>f());assert.equal(draws,0);assert.equal(frames.size,0);assert.equal(tasks.size,0);
  }
  return{variants:8,taskDraws:0,maxAttempts:2};
 }},
],[import.meta.filename,source,'studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/viewport-presentation-scheduler.ts','docs/development/contracts/N08-MAIN-FENCE-AGE-PREPARATION.json'],()=>[bundle]);
