import assert from 'node:assert/strict';
// Rejected candidate replay; ordinary production remains RAF-only.
import {createViewportPresentationOwner} from '../../artifacts/engine-product/N08/ready-task-continuation-before-jk2lc8ki/viewport-presentation-scheduler.ts';
import {runEngineGate} from '../engine/evidence.ts';

function fixture() {
  const frames=new Map(), tasks=new Map(), delays=[], events=[]; let serial=0, release;
  const owner=createViewportPresentationOwner({
    frame(fn){const id=++serial;frames.set(id,fn);return id;}, cancelFrame(id){frames.delete(id);},
    task(fn,delay){assert([0,4].includes(delay));delays.push(delay);const id=++serial;tasks.set(id,{fn,delay});return id;},cancelTask(id){tasks.delete(id);},
  });
  const state={warm:true,needed:false,result:'ready',success:true,failure:undefined,duringPresent:undefined};
  const install=id=>{
    const before=release;
    release=owner.install({
      draw(){events.push(['raf',id]);}, canPrepare:()=>state.warm, needsFrame:()=>state.needed,
      prepare(){events.push(['prepare',id]);if(state.failure==='prepare')throw Error('PREPARE');return state.result;},
      presentPrepared(){events.push(['present',id]);state.duringPresent?.();if(state.failure==='present')throw Error('PRESENT');return state.success;},
      failed(error){events.push(['failed',error.message]);},
    });before?.();
  };
  const fire=map=>{assert.equal(map.size,1);const[id,item]=map.entries().next().value;map.delete(id);(item.fn??item)();};
  return{owner,state,events,frames,tasks,delays,install,release:()=>release?.(),frame:()=>fire(frames),task:()=>fire(tasks)};
}
await runEngineGate('N08','engine-product-development/1','ready-task-raf-continuation','ARCHIVED_READY_TASK_CONTINUATION_NOT_CURRENT_PRODUCTION',[
  {id:'ready-success-retains-one-normal-raf-and-no-extra-task-loop',run(){
    const f=fixture();f.install(1);f.owner.requestPreparation();f.task();
    assert.deepEqual(f.events,[['prepare',1],['present',1]]);assert.equal(f.tasks.size,0);assert.equal(f.frames.size,1);
    f.frame();assert.deepEqual(f.events.at(-1),['raf',1]);assert.equal(f.events.length,3);assert.equal(f.frames.size+f.tasks.size,0);f.owner.dispose();
    return{earlyWholeFrames:1,normalRafChecks:1,extraTasks:0};
  }},
  {id:'requests-after-or-during-success-use-normal-raf-without-reentrant-task',run(){
    for(const during of [false,true]){
      const f=fixture();f.install(1);if(during)f.state.duringPresent=()=>f.owner.requestPreparation();
      f.owner.requestPreparation();f.task();f.state.duringPresent=undefined;
      if(!during){f.install(2);for(let i=0;i<600;i++)f.owner.requestPreparation();}
      assert.equal(f.tasks.size,0);f.frame();assert.deepEqual(f.events.at(-1),['raf',during?1:2]);
      assert.equal(f.frames.size+f.tasks.size,0);f.owner.dispose();
    }return{postSuccessRequests:600,reentrantInvalidationRetained:true,noAnimationContinuation:true};
  }},
  {id:'pending-retains-two-task-budget-ready-rejection-and-errors-retain-raf',run(){
    const f=fixture();f.install(1);f.state.result='pending';f.owner.requestPreparation();f.task();f.task();
    assert.deepEqual(f.delays,[0,4]);assert.equal(f.tasks.size,0);assert(!f.events.some(e=>e[0]==='present'));f.frame();
    for(const failure of [undefined,'prepare','present']){
      f.state.result='ready';f.state.success=false;f.state.failure=failure;f.owner.requestPreparation();f.task();
      assert.equal(f.tasks.size,0);assert.equal(f.frames.size,1);f.frame();assert.deepEqual(f.events.at(-1),['raf',1]);
    }
    assert.deepEqual(f.events.filter(e=>e[0]==='failed'),[['failed','PREPARE'],['failed','PRESENT']]);
    f.owner.dispose();return{maxTasks:2,rejectedReadyFallsBack:true,failuresDeliveredOnce:2};
  }},
  {id:'content-replacement-hidden-cold-and-disposed-stale-callbacks',run(){
    const f=fixture();f.install(1);f.state.warm=false;f.owner.requestPreparation();assert.equal(f.tasks.size,0);f.frame();
    f.state.warm=true;f.owner.requestPreparation();for(let i=2;i<=600;i++)f.install(i);f.task();
    assert.deepEqual(f.events.at(-1),['present',600]);f.release();f.frame();assert.equal(f.tasks.size+f.frames.size,0);
    f.install(601);f.owner.requestPreparation();const stale=[...f.frames.values(),...Array.from(f.tasks.values(),t=>t.fn)];
    const before=f.events.length;f.owner.dispose();f.owner.dispose();for(const cb of stale)cb();
    assert.equal(f.events.length,before);assert.equal(f.frames.size+f.tasks.size,0);
    return{coldTaskDraws:0,latestContent:600,hiddenDraws:0,staleCallbacksIgnored:stale.length};
  }},
], [import.meta.filename,'artifacts/engine-product/N08/ready-task-continuation-before-jk2lc8ki/viewport-presentation-scheduler.ts','artifacts/engine-product/N08/ready-task-continuation-before-jk2lc8ki/restoration.json','studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/webgl3d-renderer.ts','docs/development/contracts/N08-READY-TASK-PRESENTATION.json','docs/development/contracts/N08-READY-TASK-RAF-CONTINUATION.json']);
