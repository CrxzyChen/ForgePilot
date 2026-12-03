import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {createRuntimePresentationTransition} from './runtime-presentation-transition-ready.candidate.ts';
import {lifecycleTransitionPatches} from './lifecycle-transition-ready-patches.mjs';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/lifecycle-transition-check-'));
const sources={};
for(const[name,edits]of Object.entries(lifecycleTransitionPatches())){
 const path=resolve('studio/electron/renderer',name);let code=readFileSync(path,'utf8').replaceAll('\r\n','\n');
 for(const[before,after]of edits){assert.equal(code.split(before).length,2,`${name}: ${before}`);code=code.replace(before,()=>after);}
 const snapshot=join(out,name);writeFileSync(snapshot,code);sources[name]={path,sha256:hashFile(path),snapshot,sha256Snapshot:hashFile(snapshot),edits};
 if(['workbench-runtime-store.ts','viewport-presentation-scheduler.ts'].includes(name))
  await build({stdin:{contents:code,sourcefile:path,resolveDir:dirname(path),loader:'ts'},bundle:true,format:'esm',platform:'node',outfile:snapshot+'.mjs',logLevel:'silent'});
}
const {createWorkbenchRuntimeStore}=await import(pathToFileURL(join(out,'workbench-runtime-store.ts.mjs')).href);
const {createViewportPresentationOwner}=await import(pathToFileURL(join(out,'viewport-presentation-scheduler.ts.mjs')).href);
function clock(){
 let id=1;const frames=new Map(),tasks=new Map();
 return{request:f=>{const n=id++;frames.set(n,f);return n;},cancel:n=>frames.delete(n),
  frame:f=>{const n=id++;frames.set(n,f);return n;},cancelFrame:n=>frames.delete(n),
  task:(f,delay)=>{const n=id++;tasks.set(n,{f,delay});return n;},cancelTask:n=>tasks.delete(n),
  tick(){const selected=[...frames];for(const[n,f]of selected){if(!frames.has(n))continue;frames.delete(n);f();}},
  takeFrame(){const n=frames.keys().next().value;const f=frames.get(n);frames.delete(n);return f;},
  takeTask(){const n=tasks.keys().next().value;const f=tasks.get(n)?.f;tasks.delete(n);return f;},
  counts:()=>({frames:frames.size,tasks:tasks.size}),delays:()=>[...tasks.values()].map(r=>r.delay)};
}
const owner={sessionId:'session:transition',generation:1,status:'running',tick:10};
const initial={...owner,status:'paused',backend:'game-runtime',sequence:0,seed:1,stateHash:null,durationMs:null};
const cases=[];
{
 const c=clock(),g=createRuntimePresentationTransition(c);
 g.observe({...owner,renderSnapshot:{largePayload:true}});
 assert.deepEqual(g.report().owner,owner);
 g.dispose();cases.push('owner-keeps-only-lifecycle-scalars-not-runtime-payload');
}
{
 const c=clock(),g=createRuntimePresentationTransition(c);g.observe(owner);
 assert.equal(g.presented({...owner,generation:2}),false);
 assert.equal(g.presented({...owner,tick:9}),false);
 assert.equal(g.presented(owner),true);assert(g.isHolding());assert.equal(c.counts().frames,1);
 c.tick();assert(!g.isHolding());assert.equal(g.report().releases,1);
 g.observe({...owner,tick:11});assert.equal(g.presented({...owner,tick:11}),false);
 assert.equal(g.report().holds,1);cases.push('one-owned-first-picture-one-boundary-no-periodic-rearm');
}
{
 const c=clock(),g=createRuntimePresentationTransition(c);g.observe(owner);g.activity('input');
 assert.equal(g.presented(owner),false);assert.deepEqual(c.counts(),{frames:0,tasks:0});
 g.observe({...owner,status:'paused'});g.observe({...owner,tick:12});g.presented({...owner,tick:12});
 g.activity('input');assert(!g.isHolding());assert.equal(g.report().cancellations,2);
 assert.equal(g.report().releases,0);cases.push('input-cancels-armed-and-holding');
}
{
 const c=clock(),g=createRuntimePresentationTransition(c);g.observe(owner);g.presented(owner);
 const late=c.takeFrame();g.observe({...owner,status:'paused'});g.observe({...owner,generation:2});
 g.presented({...owner,generation:2});late();assert(g.isHolding());
 assert.equal(g.report().releases,0);c.tick();assert.equal(g.report().releases,1);
 cases.push('dispatched-old-callback-cannot-release-new-generation');
}
{
 for(const status of ['paused','stopped','failed','completed']){
  const c=clock(),g=createRuntimePresentationTransition(c);g.observe(owner);g.presented(owner);
  g.observe({...owner,status});assert(!g.isHolding());assert.equal(c.counts().frames,0);
 }
 const c=clock(),g=createRuntimePresentationTransition(c);g.observe(owner);g.presented(owner);
 g.dispose();g.observe({...owner,generation:2});assert.equal(g.presented({...owner,generation:2}),false);
 assert.equal(c.counts().frames,0);cases.push('pause-stop-failure-completion-and-disposal-retire');
}
{
 const c=clock(),g=createRuntimePresentationTransition(c);let notices=0;
 g.subscribe(()=>{notices++;if(g.isHolding())g.activity('reentrant-input');});
 g.observe(owner);g.presented(owner);assert.equal(notices,2);assert(!g.isHolding());assert.equal(c.counts().frames,0);
 cases.push('reentrant-input-during-hold-notification');
}
{
 const c=clock(),store=createWorkbenchRuntimeStore(initial,c);let presented=0;const ticks=[];
 store.subscribe(()=>ticks.push(store.getSnapshot().tick));store.subscribePresentation(()=>presented++);
 store.publish({...initial,...owner,sequence:1});assert.equal(presented,1);
 store.presentationTransition.presented(owner);
 for(let tick=11;tick<=20;tick++)store.publish({...initial,...owner,tick,sequence:tick});
 assert.equal(store.getSnapshot().tick,20);assert.equal(store.getPresentationSnapshot().tick,10);
 assert.equal(ticks.length,11);assert.equal(presented,1);
 c.tick();assert.equal(presented,1);c.tick();assert.equal(presented,2);assert.equal(store.getPresentationSnapshot().tick,20);
 cases.push('all-commits-reliable-while-only-view-snapshots-coalesce');
}
{
 const c=clock(),store=createWorkbenchRuntimeStore(initial,c);store.subscribePresentation(()=>{});
 const next={...initial,...owner,nativeInput:{id:'input:a',applied:0}};
 store.publish(next);store.presentationTransition.presented(owner);
 const applied={...next,tick:11,sequence:2,nativeInput:{id:'input:a',applied:1}};
 store.publish(applied);assert.equal(store.getPresentationSnapshot(),applied);assert(!store.presentationTransition.isHolding());
 assert.equal(c.counts().frames,0);
 const report=store.presentationTransition.report();
 assert.equal(store.publish({...applied,sequence:1}),false);assert.deepEqual(store.presentationTransition.report(),report);
 cases.push('committed-input-keeps-immediate-bypass-and-stale-command-rejection');
}
{
 const c=clock(),store=createWorkbenchRuntimeStore(initial,c);store.subscribePresentation(()=>{});
 store.publish({...initial,...owner});store.publish({...initial,...owner,tick:11,sequence:1});
 const stale=c.takeFrame();store.presentationTransition.presented(owner);stale();
 assert.equal(store.getPresentationSnapshot().tick,10);
 c.tick();c.tick();assert.equal(store.getPresentationSnapshot().tick,11);
 cases.push('store-dispatched-publication-is-revoked-during-hold');
}
{
 const c=clock(),scheduler=createViewportPresentationOwner(c);let held=false,draws=0,prepares=0;
 scheduler.install({isSuspended:()=>held,draw:()=>draws++,needsFrame:()=>true,canPrepare:()=>true,
  prepare:()=>{prepares++;return'pending';},failed:e=>{throw e;}});
 scheduler.requestPreparation();const oldFrame=c.takeFrame(),oldTask=c.takeTask();
 held=true;scheduler.suspend();scheduler.requestPreparation();assert.deepEqual(c.counts(),{frames:0,tasks:0});
 held=false;scheduler.requestPreparation();oldFrame();oldTask();
 assert.equal(draws,0);assert.equal(prepares,0);assert.deepEqual(c.counts(),{frames:1,tasks:1});
 assert.deepEqual(c.delays(),[0]);c.takeTask()();assert.deepEqual(c.delays(),[4]);
 c.takeTask()();assert.equal(prepares,2);assert.equal(c.counts().tasks,0);
 scheduler.dispose();assert.deepEqual(c.counts(),{frames:0,tasks:0});
 cases.push('viewport-old-dispatched-work-revoked-original-zero-four-budget-retained');
}
{
 const c=clock(),store=createWorkbenchRuntimeStore(initial,c),g=store.presentationTransition;
 const scheduler=createViewportPresentationOwner(c);let draws=0;
 store.subscribePresentation(()=>{});
 g.subscribe(()=>{if(g.isHolding())scheduler.suspend();else scheduler.requestPreparation();});
 scheduler.install({isSuspended:g.isHolding,draw:()=>{draws++;g.presented(store.getSnapshot());},
  needsFrame:()=>true,canPrepare:()=>false,prepare:()=> 'idle',failed:e=>{throw e;}});
 store.publish({...initial,...owner});scheduler.request();c.tick();assert.equal(draws,1);assert(g.isHolding());
 store.publish({...initial,...owner,tick:11,sequence:1});c.tick();assert.equal(draws,1);
 c.tick();assert.equal(draws,2);assert.equal(store.getPresentationSnapshot().tick,11);assert.equal(g.report().holds,1);
 scheduler.dispose();g.dispose();assert.deepEqual(c.counts(),{frames:0,tasks:0});
 cases.push('store-and-viewport-share-one-quiet-boundary');
}
{
 const c=clock(),g=createRuntimePresentationTransition(c);g.observe(owner);g.presented(owner);
 const retired=c.takeFrame();g.observe({...owner,generation:2});g.presented({...owner,generation:2});
 g.activity('viewport-detached',owner);retired();assert(g.isHolding());assert.equal(g.report().cancellations,1);
 g.activity('context-lost',{...owner,generation:2});assert(!g.isHolding());assert.equal(g.report().cancellations,2);
 assert.deepEqual(c.counts(),{frames:0,tasks:0});cases.push('retired-viewport-cannot-cancel-new-generation-hold');
}
{
 const c=clock(),g=createRuntimePresentationTransition(c);g.observe(owner);
 for(let i=0;i<100;i++)g.failed('resource-not-ready',owner);
 assert.equal(g.report().phase,'ARMED');assert.deepEqual(c.counts(),{frames:0,tasks:0});assert.equal(g.report().holds,0);
 assert(g.presented(owner));g.failed('draw-failed',{...owner,generation:2});assert(g.isHolding());
 g.failed('draw-failed',owner);assert(!g.isHolding());assert.deepEqual(c.counts(),{frames:0,tasks:0});
 assert.equal(g.presented(owner),false);cases.push('readiness-errors-queue-no-work-held-failure-retires-only-owned-frame');
}
{
 const c=clock(),g=createRuntimePresentationTransition(c);g.observe(owner);g.failed('resource-not-ready',owner);
 g.activity('user-input');assert.equal(g.presented(owner),false);assert.deepEqual(c.counts(),{frames:0,tasks:0});
 cases.push('input-before-first-valid-picture-prevents-late-startup-hold');
}
const paths=[import.meta.filename,resolve('scripts/engine-product/runtime-presentation-transition-ready.candidate.ts'),
 resolve('scripts/engine-product/lifecycle-transition-ready-patches.mjs')];
const result={identity:'n08-lifecycle-transition-candidate-check/1',status:'PASS',cases,failures:[],skips:[],sources,
 hashes:Object.fromEntries(paths.map(p=>[p,hashFile(p)]))};
const path=join(out,'result.json');writeFileSync(path,JSON.stringify(result,null,2));
console.log(JSON.stringify({path,status:result.status,cases:cases.length}));
