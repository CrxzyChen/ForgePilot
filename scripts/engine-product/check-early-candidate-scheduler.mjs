import assert from 'node:assert/strict';
import {createViewportPresentationOwner} from '../../studio/electron/renderer/viewport-presentation-scheduler.ts';
import {runEngineGate} from '../engine/evidence.ts';
function setup(){
  const frames=new Map(),tasks=new Map();let serial=0;
  const owner=createViewportPresentationOwner({frame:fn=>{const id=++serial;frames.set(id,fn);return id;},cancelFrame:id=>frames.delete(id),task:(fn,delay)=>{const id=++serial;tasks.set(id,{fn,delay});return id;},cancelTask:id=>tasks.delete(id)});
  const fire=map=>{assert.equal(map.size,1);const [id,item]=map.entries().next().value;map.delete(id);(item.fn??item)();};
  return{owner,frames,tasks,frame:()=>fire(frames),task:()=>fire(tasks)};
}
await runEngineGate('N08','engine-product-development/1','early-candidate-scheduler','EARLY_DISPATCH_SHARES_BOUNDED_ORDINARY_SCHEDULER_NOT_PERFORMANCE',[
  {id:'early-start-before-first-raf-coalesces-and-shares-two-task-allowance',run(){
    const f=setup(),events=[];let release;
    const install=n=>{const old=release;release=f.owner.install({draw:()=>events.push(['draw',n]),needsFrame:()=>true,canPrepare:()=>true,prepare:()=>{events.push(['prepare',n]);return'pending';},failed:()=>assert.fail()});old?.();};
    install(0);f.owner.request();assert.equal(f.tasks.size,0);
    for(let n=1;n<=600;n++){install(n);f.owner.requestPreparation();}
    assert.equal(f.frames.size,1);assert.equal(f.tasks.size,1);assert.equal(f.tasks.values().next().value.delay,0);
    f.task();assert.deepEqual(events,[['prepare',600]]);assert.equal(f.tasks.values().next().value.delay,4);
    install(601);f.task();for(let n=0;n<600;n++)f.owner.requestPreparation();assert.equal(f.tasks.size,0);
    f.frame();assert.deepEqual(events,[['prepare',600],['prepare',601],['draw',601]]);assert.equal(f.tasks.size,1);
    f.owner.dispose();assert.equal(f.tasks.size+f.frames.size,0);return{requests:1201,preparationsBeforeFirstRaf:2,taskDraws:0,latestContentDispatched:true};
  }},
  {id:'cold-idle-failure-and-retirement-preserve-queued-raf-without-task-loop',run(){
    const f=setup();let warm=false,prepares=0,draws=0;const state={},failures=[];
    f.owner.install({draw:()=>{draws++;},needsFrame:()=>false,canPrepare:()=>warm,prepare:()=>{prepares++;if(state.error)throw state.error;return'idle';},failed:e=>failures.push(e)});
    f.owner.requestPreparation();assert.equal(f.tasks.size,0);assert.equal(f.frames.size,1);
    warm=true;f.owner.requestPreparation();f.task();assert.equal(f.tasks.size,0);assert.equal(prepares,1);assert.equal(draws,0);f.frame();
    state.error=Error('early failure');f.owner.requestPreparation();f.task();assert.deepEqual(failures,[state.error]);assert.equal(f.tasks.size,0);assert.equal(f.frames.size,1);
    const stale=[...f.frames.values()];f.owner.dispose();for(const fn of stale)fn();assert.equal(draws,1);assert.equal(f.tasks.size+f.frames.size,0);
    return{coldStarts:0,idleReschedules:0,errorDeliveries:1,staleDraws:0};
  }},
],[import.meta.filename,'studio/electron/renderer/viewport-presentation-scheduler.ts','studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/webgl3d-renderer.ts','docs/development/contracts/N08-EARLY-CANDIDATE.json']);
