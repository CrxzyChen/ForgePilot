import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { EngineViewport } from '../../studio/electron/renderer/EngineViewport.tsx';
import { observeViewportDraws, beginViewportDrawObservation } from '../../studio/electron/renderer/viewport-draw-observation.ts';
import type { RuntimePublication } from '../../studio/workspace/native-runtime-publication.ts';
import { subscribeRuntimePublications } from '../../studio/workspace/runtime-publication-subscription.ts';
import type { RuntimePublicationDelivery } from '../../studio/workspace/native-runtime-controller-transport.ts';
import type { NativeObservedRenderSnapshot } from '../../studio/contracts/native-commit-ledger.ts';

const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
let subscriptions=0;
Object.assign(window,{aiGameStudio:{workspace:{onExternalChange(){subscriptions++;return()=>{subscriptions--;};}}}});
const frame=()=>new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('RAF_TIMEOUT')),3000);requestAnimationFrame(()=>{clearTimeout(timer);resolve();});});
async function until(test:()=>boolean){for(let i=0;i<120;i++){if(test())return;await frame();}throw Error('DRAW_WAIT_TIMEOUT');}
Object.assign(window,{async probe(fixture:{snapshots:NativeObservedRenderSnapshot[];publications:RuntimePublication[];projectRoot:string}){
  const controls:string[]=[];
  const seed=fixture.snapshots[0]!,canvas=document.createElement('canvas');
  const now=performance.now.bind(performance);let clocks=0;
  try {performance.now=()=>{clocks++;return now();};const noObserver=beginViewportDrawObservation(canvas,seed);check(noObserver===undefined&&clocks===0,'Default observer allocated/read clock');}
  finally {performance.now=now;}
  controls.push('default-off');
  for(const limit of [0,-1,4201,NaN]){let rejected=false;try{observeViewportDraws(canvas,limit);}catch{rejected=true;}check(rejected,'Invalid target accepted');}controls.push('invalid-targets');
  const cut=seed.commitObservation!;
  const corrupt:Record<string,NativeObservedRenderSnapshot>={missing:{...seed,commitObservation:undefined},foreign:{...seed,commitObservation:{...cut,session:'session:foreign'}},invalid:{...seed,commitObservation:{...cut,status:'INVALID'}},truncated:{...seed,commitObservation:{...cut,status:'TRUNCATED'}},future:{...seed,tick:cut.committedThrough+1},badCut:{...seed,commitObservation:{...cut,cutId:NaN}},badRevision:{...seed,commitObservation:{...cut,revision:42 as unknown as string}}};
  for(const [name,s] of Object.entries(corrupt)){
    const observer=observeViewportDraws(canvas,2);beginViewportDrawObservation(canvas,s)?.success(s);
    check(observer.report().status==='INVALID'&&observer.report().frames.length===0,'Accepted '+name);controls.push(name);
  }
  {
    const observer=observeViewportDraws(canvas,3),candidate={...seed,tick:5,commitObservation:{...cut,committedThrough:7,cutId:20}};
    const drawn={...candidate,tick:3};beginViewportDrawObservation(canvas,candidate)?.success(drawn);
    const later={...candidate,tick:7,commitObservation:{...candidate.commitObservation,cutId:21}};
    beginViewportDrawObservation(canvas,later)?.success(later);
    check(observer.report().frames[0]?.tick===3&&observer.report().frames[0]?.committedThrough===7,'Lagged display lost independent frontier');
    beginViewportDrawObservation(canvas,candidate)?.success(candidate);
    check(observer.report().status==='INVALID','Regressing cut accepted');controls.push('lagged-display','coalesced-commits','regressing-cut');
  }
  {
    const observer=observeViewportDraws(canvas,2);beginViewportDrawObservation(canvas,seed)?.pending();beginViewportDrawObservation(canvas,seed)?.failed();
    check(observer.report().pending===1&&observer.report().failedDraws===1&&observer.report().frames.length===0&&observer.report().status==='INVALID','Pending/failure fabricated frames');controls.push('pending-and-failed');
  }
  {
    const observer=observeViewportDraws(canvas,2);beginViewportDrawObservation(canvas,seed)?.success(seed);
    beginViewportDrawObservation(canvas,{...seed,generation:seed.generation+1});check(observer.report().failure==='DRAW_OWNER_CHANGED','Changed owner accepted');controls.push('owner-generation');
  }
  {
    const observer=observeViewportDraws(canvas,2);beginViewportDrawObservation(canvas,seed)?.success({...seed,generation:seed.generation+1});
    check(observer.report().failure==='INVALID_DRAWN_IDENTITY','Foreign actual draw accepted');controls.push('drawn-owner');
  }
  {
    const observer=observeViewportDraws(canvas,2);beginViewportDrawObservation(canvas,seed)?.success(seed);beginViewportDrawObservation(canvas,seed)?.success({...seed,tick:0});
    check(observer.report().failure==='INVALID_DRAWN_IDENTITY','Regressing actual draw accepted');controls.push('drawn-regression');
  }
  {
    const observer=observeViewportDraws(canvas,2);for(let i=0;i<43201;i++)beginViewportDrawObservation(canvas,seed)?.pending();
    check(observer.report().status==='INVALID'&&observer.report().pending===43200&&observer.report().frames.length===0,'Attempt bound missing');controls.push('attempt-capacity');
  }
  {
    const observer=observeViewportDraws(canvas);for(let i=0;i<4200;i++)beginViewportDrawObservation(canvas,seed)?.success(seed);
    const report=observer.report();check(report.status==='CAPTURED'&&report.frames.length===4200&&report.frames.at(-1)?.ordinal===4200&&new Set(report.frames.map(f=>f.drawId)).size===4200,'Full draw capacity invalid');
    check(beginViewportDrawObservation(canvas,seed)===undefined,'Capacity did not detach');controls.push('exact-4200-capacity');
  }
  {
    const observer=observeViewportDraws(canvas,1);let busy=false;try{observeViewportDraws(canvas,1);}catch{busy=true;}check(busy,'Duplicate owner accepted');
    beginViewportDrawObservation(canvas,seed)?.success(seed);check(observer.report().status==='CAPTURED','Target did not retire');
    check(beginViewportDrawObservation(canvas,seed)===undefined,'Completed observer remains active');
    const report=observer.report();report.frames[0]!.tick=999;check(observer.report().frames[0]?.tick===seed.tick,'Report alias');controls.push('single-owner','target-retirement','detached-report');
  }
  // Actual ordinary publication encoder/decoder, followed by the actual React
  // viewport. Raw host snapshots are never patched to manufacture a cut.
  const decoded:NativeObservedRenderSnapshot[]=[],kinds:string[]=[];let receive:((update:RuntimePublicationDelivery)=>void)|undefined,refreshes=0;
  const unsubscribe=subscribeRuntimePublications(listener=>{receive=listener;return()=>{receive=undefined;};},async()=>{refreshes++;},summary=>decoded.push(summary.renderSnapshot as NativeObservedRenderSnapshot),'message-port-transfer/1');
  for(const update of fixture.publications){kinds.push(update.render.kind);receive!(update);}
  check(refreshes===1&&decoded.length===4,'Publication subscription failed');unsubscribe();
  for(let i=0;i<decoded.length;i++)check(JSON.stringify(decoded[i]!.commitObservation)===JSON.stringify(fixture.snapshots[i]!.commitObservation),'Publication lost metadata');
  const root=createRoot(document.getElementById('root')!);
  const sources={};
  const render=(snapshot:NativeObservedRenderSnapshot,grid=false)=>flushSync(()=>root.render(<EngineViewport mode="game" snapshot={snapshot} projectRoot={fixture.projectRoot} assetSources={sources} showGrid={grid}/>));
  render(decoded[0]!);await until(()=>!!document.querySelector<HTMLCanvasElement>('.engine-viewport-webgl')?.dataset.renderTick);
  const webgl=document.querySelector<HTMLCanvasElement>('.engine-viewport-webgl')!;
  check(webgl,'Missing actual viewport canvas');
  const observer=observeViewportDraws(webgl,4);
  render(decoded[0]!,true);await until(()=>observer.report().frames.length===1);
  render(decoded[0]!,false);await until(()=>observer.report().frames.length===2);
  render(decoded[2]!);await until(()=>observer.report().frames.length===3);
  render(decoded[3]!);await until(()=>observer.report().status==='CAPTURED');
  const actual=observer.report();check(JSON.stringify(actual.frames.map(f=>f.tick))==='[1,1,5,7]','Wrong actual drawn ticks');
  check(actual.frames.every(f=>f.tick<=f.committedThrough&&f.drawEndMs>=f.drawStartMs),'Invalid actual cut/time');
  check(new Set(actual.frames.map(f=>f.drawId)).size===4,'Duplicate draw identity');
  check(actual.frames.every(f=>!f.reusedPixels),'WebGL shape draw mislabeled as Canvas reuse');
  Object.assign(window,{async finishObservation(){
    const retiring=observeViewportDraws(webgl,4);flushSync(()=>root.unmount());await frame();await frame();
    check(retiring.report().status==='STOPPED'&&subscriptions===0,'Unmount left observer/subscription');
    // A separately labeled controlled resource-free payload exercises the real
    // Canvas reuse branch. The ordinary native shape fixture above uses WebGL.
    const payload=Object.freeze({...decoded[2]!.payload,drawables:Object.freeze([])});
    const emptyRoot=createRoot(document.getElementById('root')!);
    const paint=(snapshot:NativeObservedRenderSnapshot)=>flushSync(()=>emptyRoot.render(<EngineViewport mode="game" snapshot={{...snapshot,payload}} projectRoot={fixture.projectRoot} assetSources={sources}/>));
    paint(decoded[2]!);await until(()=>document.querySelector<HTMLCanvasElement>('.engine-viewport-webgl')?.dataset.renderTick==='5');
    const emptyCanvas=document.querySelector<HTMLCanvasElement>('.engine-viewport-webgl')!,reuse=observeViewportDraws(emptyCanvas,1);
    paint(decoded[3]!);await until(()=>reuse.report().status==='CAPTURED');check(reuse.report().frames[0]?.reusedPixels,'Controlled Canvas frame was not reused');
    const overlay=document.querySelector<HTMLCanvasElement>('.engine-viewport-overlay')!;
    const pixel=[...overlay.getContext('2d')!.getImageData(0,0,1,1).data];check(pixel[3]===255,'Controlled background was not painted');
    flushSync(()=>emptyRoot.unmount());await frame();check(subscriptions===0,'Controlled view retained subscription');
    return {status:'PASS',retired:retiring.report(),controlledCanvasReuse:reuse.report(),controlledPixel:pixel,subscriptions};
  }});
  return {status:'PASS',controls,actual,publicationKinds:kinds,subscriptions};
}});
