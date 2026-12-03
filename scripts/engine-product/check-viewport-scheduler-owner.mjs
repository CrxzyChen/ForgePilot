import assert from 'node:assert/strict';
import {createViewportPresentationOwner} from '../../studio/electron/renderer/viewport-presentation-scheduler.ts';
import {runEngineGate} from '../engine/evidence.ts';
function clock(){
  const frames=new Map(),tasks=new Map();let serial=0,cancelled=0;
  const api={frame:fn=>{const id=++serial;frames.set(id,fn);return id;},cancelFrame:id=>{frames.delete(id);cancelled++;},task:(fn,delay)=>{const id=++serial;tasks.set(id,{fn,delay});return id;},cancelTask:id=>{tasks.delete(id);cancelled++;}};
  return{api,frames,tasks,cancelled:()=>cancelled,frame:()=>{assert.equal(frames.size,1);const [id,fn]=frames.entries().next().value;frames.delete(id);fn();},task:()=>{assert.equal(tasks.size,1);const [id,{fn}]=tasks.entries().next().value;tasks.delete(id);fn();}};
}
await runEngineGate('N08','engine-product-development/1','viewport-scheduler-owner','COMMITTED_CONTENT_CALLBACK_LIFETIME_NOT_PERFORMANCE',[
  {id:'600-content-installs-preserve-one-queued-raf-and-dispatch-latest-only',run(){
    const c=clock(),owner=createViewportPresentationOwner(c.api),draws=[],preparations=[];
    const callbacks=n=>({draw:()=>draws.push(n),needsFrame:()=>true,canPrepare:()=>true,prepare:()=>{preparations.push(n);return'pending';},failed:()=>assert.fail('Unexpected failure')});
    let release;
    for(let i=1;i<=600;i++){const previous=release;release=owner.install(callbacks(i));previous?.();owner.request();}
    assert.equal(c.frames.size,1);assert.equal(c.cancelled(),0);c.frame();assert.deepEqual(draws,[600]);
    assert.equal(c.tasks.values().next().value.delay,0);
    const release600=release;release=owner.install(callbacks(601));release600();c.task();assert.deepEqual(preparations,[601]);
    assert.equal(c.tasks.values().next().value.delay,4);
    const release601=release;release=owner.install(callbacks(602));release601();c.task();assert.deepEqual(preparations,[601,602]);
    assert.equal(c.tasks.size,0);assert.equal(c.frames.size,1);assert.equal(c.cancelled(),0);
    release();c.frame();assert.deepEqual(draws,[600]);assert.equal(c.frames.size,0);owner.dispose();
    return{contentInstalls:602,queuedRafCancelledByContent:0,queuedTasksCancelledByContent:0,staleCallbackCalls:0,preparationLimitPreserved:2};
  }},
  {id:'hidden-effect-and-mount-retirement-release-callbacks-and-both-handles',run(){
    const c=clock(),owner=createViewportPresentationOwner(c.api);let draws=0,preparations=0;
    const callbacks={draw:()=>{draws++;},needsFrame:()=>true,canPrepare:()=>true,prepare:()=>{preparations++;return'pending';},failed:()=>assert.fail()};
    const release=owner.install(callbacks);owner.request();c.frame();release();c.task();c.frame();assert.equal(preparations,0);assert.equal(draws,1);assert.equal(c.tasks.size+c.frames.size,0);
    owner.install(callbacks);owner.request();c.frame();const stale=[...c.frames.values(),...[...c.tasks.values()].map(t=>t.fn)];owner.dispose();owner.dispose();for(const callback of stale)callback();assert.equal(draws,2);assert.equal(preparations,0);assert.equal(c.tasks.size+c.frames.size,0);assert.throws(()=>owner.install(callbacks),/OWNER_DISPOSED/);
    const replacement=createViewportPresentationOwner(c.api);assert.notEqual(replacement.token,owner.token);assert(Object.isFrozen(owner.token));assert.deepEqual(Object.keys(owner.token),[]);replacement.install({...callbacks,needsFrame:()=>false});replacement.request();c.frame();assert.equal(draws,3);replacement.dispose();return{hiddenNoop:true,staleHandlesIgnored:stale.length,freshMountWorks:true,distinctEmptyOwnerTokens:true};
  }},
],[import.meta.filename,'studio/electron/renderer/viewport-presentation-scheduler.ts','studio/electron/renderer/EngineViewport.tsx','docs/development/contracts/N08-VIEWPORT-SCHEDULER-OWNER.json','docs/development/contracts/N08-VIEWPORT-CONTINUATION-OWNER.json']);
