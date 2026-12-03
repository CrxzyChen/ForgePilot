/* oxlint-disable react/react-compiler -- Measurement-only fixture deliberately counts render invocations and exposes its panel selector to the driver. */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { WorkbenchRuntimePanelView, WorkbenchRuntimeView } from '../../studio/electron/renderer/WorkbenchRuntimeView.tsx';
import { createWorkbenchRuntimeStore } from '../../studio/electron/renderer/workbench-runtime-store.ts';
import type { RuntimeSessionSummary as Summary } from '../../studio/workspace/workspace-types.ts';

const initial:Summary={backend:'game-runtime',sessionId:'session:panel',generation:1,sequence:0,tick:0,seed:16,stateHash:null,durationMs:null,status:'running'};
const store=createWorkbenchRuntimeStore(initial),counts={original:0,candidate:0,footer:0};
let choose:(panel:string)=>void=()=>{};
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
type View=Partial<Summary>;
function visible(runtime:View,panel:string){
 const diagnostics=runtime.diagnostics??[];
 return panel==='debug'?{diagnostics,pausedAt:runtime.pausedAt,watches:runtime.watches??[]}:
  panel==='profiler'?{diagnostics,tick:runtime.tick,durationMs:runtime.durationMs,memoryUsedBytes:runtime.memoryUsedBytes,operations:runtime.operations,events:runtime.events}:
  panel==='event-timeline'?{diagnostics,timeline:runtime.timeline??[]}:{diagnostics};
}
function App(){
 const [panel,setPanel]=useState('console');choose=setPanel;
 return <>
  <WorkbenchRuntimeView store={store}>{r=>{counts.original++;return <pre id="original">{JSON.stringify(visible(r,panel))}</pre>;}}</WorkbenchRuntimeView>
  <WorkbenchRuntimePanelView store={store} panel={panel}>{r=>{counts.candidate++;return <pre id="candidate">{JSON.stringify(visible(r,panel))}</pre>;}}</WorkbenchRuntimePanelView>
  <WorkbenchRuntimeView store={store}>{r=>{counts.footer++;return <span id="footer">{r.status} · Tick {r.tick}</span>;}}</WorkbenchRuntimeView>
 </>;
}
const element=document.createElement('main');document.body.appendChild(element);const root=createRoot(element);
flushSync(()=>root.render(<App/>));
Object.assign(window,{runPanelProbe(){
 let comparisons=0,sequence=0;const phases=[];
 const compare=()=>{check(document.querySelector('#original')!.textContent===document.querySelector('#candidate')!.textContent,'Visible panel mismatch');comparisons++;};
 const publish=(extra:Partial<Summary>={})=>{sequence++;flushSync(()=>store.publish({...initial,sequence,tick:sequence,diagnostics:[],...extra}));compare();};
 for(const panel of ['console','tasks','tests','problems']){
  flushSync(()=>choose(panel));const before={...counts};
  for(let i=0;i<600;i++)publish({durationMs:i,watches:[{tick:sequence+1,path:'counter',value:i}],timeline:[{tick:sequence+1,kind:'event:emit'}]});
  const delta={original:counts.original-before.original,candidate:counts.candidate-before.candidate,footer:counts.footer-before.footer};
  check(delta.original===600&&delta.candidate===0&&delta.footer===600,'Unchanged bottom or footer delivery');phases.push({panel,delta});
 }
 const diagnostic={code:'FAILURE',severity:'error' as const,tick:sequence,phase:'fixed',message:'visible error',systemId:null,objectId:null,moduleId:null,file:'scripts/main.ts',line:2,column:1};
 const rows=[diagnostic];publish({status:'failed',diagnostics:rows});rows[0]!.message='mutated error';publish({diagnostics:rows});rows.length=0;publish({diagnostics:rows});
 for(const panel of ['debug','profiler','event-timeline']){
  flushSync(()=>choose(panel));compare();const before={...counts};
  for(let i=0;i<20;i++)publish({pausedAt:{scopes:{value:i},callStack:[{line:i}]},watches:[{tick:sequence+1,path:'counter',value:i}],timeline:[{tick:sequence+1,kind:'command'}],durationMs:i/10,memoryUsedBytes:i,operations:i+1,events:i+2});
  check(counts.original-before.original===20&&counts.candidate-before.candidate===20,'Visible active data updates');
  phases.push({panel,updates:20});
 }
 check(document.querySelector('#footer')!.textContent==='running · Tick '+sequence,'Latest footer Tick');
 flushSync(()=>root.unmount());const retired={...counts};sequence++;
 flushSync(()=>store.publish({...initial,sequence,tick:sequence}));
 check(JSON.stringify(counts)===JSON.stringify(retired),'Unmounted callbacks');
 return{status:'PASS',phases,comparisons,counts,latestVisibleTick:sequence-1,retired:true};
}});
