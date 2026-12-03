import assert from 'node:assert/strict';
import { createWorkbenchRuntimeStore } from '../../studio/electron/renderer/workbench-runtime-store.ts';
import type { RuntimeSessionSummary as Summary } from '../../studio/workspace/workspace-types.ts';
import { runEngineGate } from './evidence.ts';

const baseline=process.argv.includes('--baseline');
const create=baseline
  ? (store: ReturnType<typeof createWorkbenchRuntimeStore>, _panel:string)=>store
  : (await import('../../studio/electron/renderer/workbench-panel-runtime-source.ts')).createWorkbenchPanelRuntimeSource;
const initial:Summary={backend:'game-runtime',sessionId:'session:panel',generation:1,sequence:0,tick:0,seed:16,stateHash:null,durationMs:null,status:'running'};
const diagnostic=(tick:number)=>({code:'PANEL_TEST',severity:'error' as const,message:'failure '+tick,tick,phase:'fixed',systemId:null,objectId:null,moduleId:null,file:'scripts/main.ts',line:2,column:1});
await runEngineGate('R16','r16-bottom-panel-subscription/1',baseline?'bottom-panel-subscription-baseline':'bottom-panel-subscription',baseline?'BASELINE':'SELECTED_PANEL_SEMANTICS_NOT_RSS',[
 {id:'600-empty-diagnostic-ticks-do-not-update-inactive-bottom-content',run(){
  const results=[];
  for(const panel of ['console','tasks','tests','problems']){
   const store=createWorkbenchRuntimeStore(initial),source=create(store,panel);let changes=0;const first=source.getSnapshot();const off=source.subscribe(()=>changes++);
   for(let tick=1;tick<=600;tick++)store.publish({...initial,tick,sequence:tick,durationMs:tick,diagnostics:[],watches:[{tick,path:'counter',value:tick}],timeline:[{tick,kind:'event:emit'}]});
   off();results.push({panel,changes});assert.equal(changes,0);assert.equal(source.getSnapshot(),first);assert.equal(store.getSnapshot().tick,600);
  }
  return{results,authoritativeTicks:600};
 }},
 {id:'diagnostic-change-clear-and-reused-mutable-array-remain-visible',run(){
  const store=createWorkbenchRuntimeStore(initial),source=create(store,'problems');let changes=0;const off=source.subscribe(()=>changes++);
  const rows=[diagnostic(1)];store.publish({...initial,sequence:1,diagnostics:rows});assert.equal(source.getSnapshot().diagnostics?.[0]?.tick,1);
  rows[0]!.message='changed in place';store.publish({...initial,sequence:2,diagnostics:rows});assert.equal(source.getSnapshot().diagnostics?.[0]?.message,'changed in place');
  rows.length=0;store.publish({...initial,sequence:3,diagnostics:rows});assert.equal(source.getSnapshot().diagnostics?.length,0);
  store.publish({...initial,sequence:4,status:'failed',diagnostics:[diagnostic(4)]});assert.equal(source.getSnapshot().diagnostics?.[0]?.tick,4);
  assert.equal(changes,4);off();store.publish({...initial,sequence:5});assert.equal(changes,4);return{changes,mutableArray:true,unsubscribe:true};
 }},
 {id:'debug-profiler-timeline-keep-all-visible-updates',run(){
  for(const panel of ['debug','profiler','event-timeline']){
   const store=createWorkbenchRuntimeStore(initial),source=create(store,panel);let changes=0;const off=source.subscribe(()=>changes++);
   for(let tick=1;tick<=600;tick++){
    const next={...initial,sequence:tick,tick,durationMs:tick/10,memoryUsedBytes:tick,operations:tick+1,events:tick+2,pausedAt:{scopes:{count:tick},callStack:[{line:tick}]},watches:[{tick,path:'counter',value:tick}],timeline:[{tick,kind:'event:emit'}]};
    store.publish(next);const got=source.getSnapshot();
    if(panel==='debug'){assert.deepEqual(got.pausedAt,next.pausedAt);assert.deepEqual(got.watches,next.watches);}
    if(panel==='profiler')for(const key of ['tick','durationMs','memoryUsedBytes','operations','events'] as const)assert.equal(got[key],next[key]);
    if(panel==='event-timeline')assert.deepEqual(got.timeline,next.timeline);
   }
   assert.equal(changes,600);off();
  }
  return{panels:3,visibleUpdatesEach:600};
 }},
 {id:'panel-switch-reads-latest-store-and-stale-snapshots-still-rejected',run(){
  const store=createWorkbenchRuntimeStore(initial),consoleSource=create(store,'console');const off=consoleSource.subscribe(()=>{});
  const next={...initial,sequence:500,tick:500,durationMs:5,watches:[{tick:500,path:'latest',value:500}],timeline:[{tick:500,kind:'command'}]};store.publish(next);off();
  assert.equal(create(store,'profiler').getSnapshot().tick,500);assert.deepEqual(create(store,'debug').getSnapshot().watches,next.watches);assert.deepEqual(create(store,'event-timeline').getSnapshot().timeline,next.timeline);
  assert.equal(store.publish({...initial,sequence:400,tick:400}),false);assert.equal(store.getSnapshot(),next);return{latestTick:500,staleRejected:true};
 }},
 {id:'independent-subscribers-survive-interleaved-snapshot-reads',run(){
  const store=createWorkbenchRuntimeStore(initial),source=create(store,'profiler');let a=0,b=0;
  const readFirst=store.subscribe(()=>source.getSnapshot());const offA=source.subscribe(()=>a++),offB=source.subscribe(()=>b++);
  store.publish({...initial,sequence:1,tick:1});assert.equal(a,1);assert.equal(b,1);offA();
  store.publish({...initial,sequence:2,tick:2});assert.equal(a,1);assert.equal(b,2);offB();readFirst();return{a,b};
 }},
],['scripts/engine/check-r16-bottom-panel-subscription.ts','docs/testing/R16-BOTTOM-PANEL-SUBSCRIPTION.json','studio/electron/renderer/workbench-runtime-store.ts',...(baseline?[]:['studio/electron/renderer/workbench-panel-runtime-source.ts'])]);
