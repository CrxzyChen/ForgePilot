/* oxlint-disable react/react-compiler -- Isolated render-count fixture observes invocations and exposes the test selector. */
import { useMemo,useState,useSyncExternalStore,type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { WorkbenchRuntimePanelView,WorkbenchRuntimeView } from '../../studio/electron/renderer/WorkbenchRuntimeView.tsx';
import { createWorkbenchRuntimeStore,type WorkbenchRuntimeStore } from '../../studio/electron/renderer/workbench-runtime-store.ts';
import type { RuntimeSessionSummary as Summary } from '../../studio/workspace/workspace-types.ts';
// @ts-expect-error Frozen pre-change source is supplied by the isolated runner.
import { createWorkbenchPanelRuntimeSource as originalSource } from 'r16-previous-panel-source';
type Value=Partial<Summary>&{diagnosticCount?:number};
function Original({store,panel,children}:{store:WorkbenchRuntimeStore;panel:string;children:(v:Value)=>ReactNode}){
 const source=useMemo(()=>originalSource(store,panel),[store,panel]);
 return children(useSyncExternalStore(source.subscribe,source.getSnapshot) as Value);
}
const initial:Summary={backend:'game-runtime',sessionId:'session:diagnostic-count',generation:1,sequence:0,tick:0,seed:16,stateHash:null,durationMs:null,status:'running'};
const diagnostic=(tick:number)=>({code:'NATIVE_ADVANCE_OVER_BUDGET',severity:'info' as const,tick,message:'diagnostic '+tick,phase:'game-runtime',systemId:null,objectId:null,moduleId:null,file:'',line:0,column:0});
const store=createWorkbenchRuntimeStore({...initial,diagnostics:[diagnostic(0)]});
const renders={before:0,after:0,footer:0};let choose:(p:string)=>void=()=>{};
function visible(v:Value,panel:string){
 const count=v.diagnosticCount??v.diagnostics?.length??0;
 return panel==='problems'?{count,rows:v.diagnostics??[]}:
  panel==='debug'?{count,pausedAt:v.pausedAt,watches:v.watches??[]}:
  panel==='profiler'?{count,tick:v.tick,durationMs:v.durationMs,memoryUsedBytes:v.memoryUsedBytes,operations:v.operations,events:v.events}:
  panel==='event-timeline'?{count,timeline:v.timeline??[]}:{count};
}
function App(){const[panel,setPanel]=useState('console');choose=setPanel;return <>
 <Original store={store} panel={panel}>{v=>{renders.before++;return <pre id="before">{JSON.stringify(visible(v,panel))}</pre>;}}</Original>
 <WorkbenchRuntimePanelView store={store} panel={panel}>{v=>{renders.after++;return <pre id="after">{JSON.stringify(visible(v,panel))}</pre>;}}</WorkbenchRuntimePanelView>
 <WorkbenchRuntimeView store={store}>{v=>{renders.footer++;return <span id="footer">Tick {v.tick}</span>;}}</WorkbenchRuntimeView>
 </>;}
const host=document.createElement('main');document.body.appendChild(host);const root=createRoot(host);flushSync(()=>root.render(<App/>));
const check=(condition:unknown,message:string)=>{if(!condition)throw Error(message);};
Object.assign(window,{runDiagnosticCountProbe(){
 let sequence=0,comparisons=0;const rows=[];
 const compare=()=>{check(document.querySelector('#before')!.textContent===document.querySelector('#after')!.textContent,'Visible mismatch');comparisons++;};
 const publish=(diagnostics=[diagnostic(sequence+1)],extra:Partial<Summary>={})=>{sequence++;flushSync(()=>store.publish({...initial,sequence,tick:sequence,diagnostics,...extra}));compare();};
 for(const panel of ['console','tasks','tests','debug','event-timeline']){
  flushSync(()=>choose(panel));compare();const start={...renders};
  for(let i=0;i<600;i++)publish();
  const delta={before:renders.before-start.before,after:renders.after-start.after,footer:renders.footer-start.footer};
  check(delta.before===600&&delta.after===0&&delta.footer===600,'Same-count work regression');rows.push({panel,delta});
 }
 const mutable=[diagnostic(sequence)];publish(mutable);mutable.push(diagnostic(sequence));publish(mutable);mutable.length=0;publish(mutable);
 const saved=[diagnostic(sequence+1)];publish(saved);saved[0]!.message='latest hidden diagnostic';publish(saved);
 flushSync(()=>choose('problems'));compare();check(document.querySelector('#after')!.textContent!.includes('latest hidden diagnostic'),'Stale detail on switch');
 const detailStart={...renders};for(let i=0;i<30;i++)publish();check(renders.after-detailStart.after===30&&renders.before-detailStart.before===30,'Problems details lost');
 for(const panel of ['debug','profiler','event-timeline']){
  flushSync(()=>choose(panel));compare();const start={...renders};
  for(let i=0;i<20;i++)publish(undefined,{pausedAt:{scopes:{counter:i}},watches:[{tick:sequence+1,path:'counter',value:i}],timeline:[{tick:sequence+1,kind:'command'}],durationMs:i,memoryUsedBytes:i,operations:i,events:i});
  check(renders.before-start.before===20&&renders.after-start.after===20,'Active panel updates lost');
 }
 check(document.querySelector('#footer')!.textContent==='Tick '+sequence,'Footer stale');const finalTick=sequence;
 flushSync(()=>root.unmount());const retired={...renders};flushSync(()=>store.publish({...initial,sequence:++sequence,tick:sequence}));
 check(JSON.stringify(retired)===JSON.stringify(renders),'Callbacks after unmount');
 return{status:'PASS',rows,comparisons,latestVisibleTick:finalTick,problemDetailUpdates:30,activePanelUpdates:60,renders,retired:true};
}});
