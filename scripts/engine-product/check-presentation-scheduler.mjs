import assert from 'node:assert/strict';
import {createViewportPresentationScheduler} from '../../studio/electron/renderer/viewport-presentation-scheduler.ts';
import {runEngineGate} from '../engine/evidence.ts';
function fixture(){
  const frames=new Map(),tasks=new Map(),delays=[];let next=0,draws=0,prepares=0,pending=true,needed=true,error;
  const clock={frame:fn=>{const id=++next;frames.set(id,fn);return id;},cancelFrame:id=>frames.delete(id),task:(fn,delay)=>{assert([0,4].includes(delay));delays.push(delay);const id=++next;tasks.set(id,fn);return id;},cancelTask:id=>tasks.delete(id)};
  const failures=[];
  const scheduler=createViewportPresentationScheduler({draw:()=>{draws++;},needsFrame:()=>needed,canPrepare:()=>pending,prepare:()=>{prepares++;if(error)throw error;return pending?'pending':'ready';},failed:e=>failures.push(e)},clock);
  const fire=map=>{assert.equal(map.size,1);const [id,fn]=map.entries().next().value;map.delete(id);fn();};
  return{scheduler,frames,tasks,failures,delays,fireFrame:()=>fire(frames),fireTask:()=>fire(tasks),setPending:v=>{pending=v;},setNeeded:v=>{needed=v;},setError:v=>{error=v;},counts:()=>({draws,prepares})};
}
await runEngineGate('N08','engine-product-development/1','presentation-scheduler','BOUNDED_PREPARATION_SCHEDULING_NOT_PERFORMANCE',[
  {id:'coalesces-publications-two-tasks-per-raf-and-never-draws-in-task',run(){
    const f=fixture();for(let i=0;i<100;i++)f.scheduler.request();assert.equal(f.frames.size,1);assert.equal(f.tasks.size,0);
    f.fireFrame();assert.deepEqual(f.counts(),{draws:1,prepares:0});assert.equal(f.tasks.size,1);
    for(let i=0;i<100;i++)f.scheduler.request();assert.equal(f.frames.size,1);
    f.fireTask();f.fireTask();assert.deepEqual(f.counts(),{draws:1,prepares:2});assert.equal(f.tasks.size,0);assert.deepEqual(f.delays,[0,4]);
    f.fireFrame();assert.equal(f.tasks.size,1);f.setPending(false);f.fireTask();assert.deepEqual(f.counts(),{draws:2,prepares:3});assert.equal(f.tasks.size,0);
    f.setNeeded(false);f.fireFrame();assert.equal(f.frames.size,0);assert.equal(f.tasks.size,0);f.scheduler.dispose();return{maxTasksPerRaf:2,taskDraws:0};
  }},
  {id:'cleanup-cancels-both-handles-and-stale-already-queued-callbacks',run(){
    const f=fixture();f.scheduler.request();f.fireFrame();const callbacks=[...f.frames.values(),...f.tasks.values()];f.scheduler.dispose();f.scheduler.dispose();f.scheduler.request();assert.equal(f.frames.size,0);assert.equal(f.tasks.size,0);
    for(const callback of callbacks)callback();assert.deepEqual(f.counts(),{draws:1,prepares:0});return{staleCallbacksIgnored:callbacks.length};
  }},
  {id:'preparation-failure-is-delivered-once-with-next-raf-retained-and-no-task-retry',run(){
    const f=fixture(),failure=Error('controlled GPU failure');f.scheduler.request();f.fireFrame();f.setError(failure);f.fireTask();assert.deepEqual(f.failures,[failure]);assert.equal(f.tasks.size,0);assert.equal(f.frames.size,1);f.scheduler.dispose();return{failures:1,hiddenRetries:0};
  }},
],[import.meta.filename,'studio/electron/renderer/viewport-presentation-scheduler.ts','studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/webgl3d-renderer.ts','docs/development/contracts/N08-PRESENTATION-CONTINUATION.json','docs/development/contracts/N08-PRESENTATION-CONTINUATION-REFINEMENT.json']);
