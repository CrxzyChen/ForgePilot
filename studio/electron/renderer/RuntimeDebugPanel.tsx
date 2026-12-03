import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {WorkbenchRuntimeStore} from './workbench-runtime-store.ts';
import type {NativePreviewStatus} from '../../contracts/native-preview.ts';
import {NATIVE_DEBUG_CAPABILITIES} from '../../contracts/native-debug-capabilities.ts';
import './runtime-debug-panel.css';
import {SourceDebugPanel,type SourceBreakpointRequest} from './SourceDebugPanel.tsx';
import type {ScriptDebugView} from '../../contracts/script-debug.ts';
type Receipt={inputLogId:string;projectRevision:string;ticks:number;inputs:number};
type Replay={status:string;comparison:string;reportId:string;sessionId:string;executionRevision:string;tick:number};
export function RuntimeDebugPanel({store,preview,actions,command,start,open,startSource,breakpointRequest,onSourceView}:{
 store:WorkbenchRuntimeStore;preview:NativePreviewStatus|null;actions:readonly {id:string}[];
 command:(name:string,args?:Record<string,unknown>)=>Promise<unknown>;start:(restart:boolean)=>Promise<unknown>;
 open:(path:string,line?:number,column?:number)=>void;
 startSource?:(world?:boolean)=>Promise<unknown>;breakpointRequest?:SourceBreakpointRequest;onSourceView?:(view:ScriptDebugView|null)=>void;
}){
 const [modeSelection,setModeSelection]=useState<{mode:'record'|'source';nonce?:number}>({mode:'record'});
 const mode=breakpointRequest&&breakpointRequest.nonce!==modeSelection.nonce?'source':modeSelection.mode;
 const setMode=(value:'record'|'source')=>setModeSelection({mode:value,nonce:breakpointRequest?.nonce});
 const state=useSyncExternalStore(store.subscribePresentation,store.getPresentationSnapshot);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[action,setAction]=useState(''),[value,setValue]=useState('1');
 const [record,setRecord]=useState<Receipt|null>(null),[replay,setReplay]=useState<Replay|null>(null),[trace,setTrace]=useState('');
 const live=useRef(true);useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 const blocked=!!preview&&!preview.processRetired,paused=state.status==='paused',active=['paused','running','failed'].includes(state.status);
 const selected=action||actions[0]?.id||'';
 const run=async(work:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setError('');try{await work();}catch(e){if(live.current)setError(String(e));}finally{if(live.current)setBusy(false);}};
 return <><div className="runtime-debug-panel"><fieldset className="runtime-debug-actions" aria-label="调试模式"><button aria-pressed={mode==='record'} onClick={()=>setMode('record')}>输入记录与回放</button>{startSource&&<button aria-pressed={mode==='source'} onClick={()=>setMode('source')}>源码断点</button>}</fieldset></div>{mode==='source'&&startSource?<SourceDebugPanel command={command} start={startSource} open={open} blocked={blocked} request={breakpointRequest} onView={onSourceView}/>:<div className="runtime-debug-panel" aria-label="原生功能调试" data-status={state.status} data-tick={state.tick}>
  <header><strong>功能调试</strong><span>{blocked?'原生预览占用中，请先停止游戏':`${state.status} · Tick ${state.tick}`}</span></header>
  <p>调试已保存的项目源。重启会重新编译并重置游戏；语义输入记录仅在下方显式启动时启用。</p>
  <div className="runtime-debug-actions">
   <button disabled={busy||blocked||active} onClick={()=>void run(async()=>{setRecord(null);setReplay(null);setTrace('');await start(false);})}>开始记录调试</button>
   <button disabled={busy||blocked||!active} onClick={()=>void run(async()=>{setRecord(null);setReplay(null);setTrace('');await start(true);})}>重编译并重启调试</button>
   <button disabled={busy||blocked||state.status!=='running'} onClick={()=>void run(()=>command('runtime.pause'))}>暂停调试</button>
   <button disabled={busy||blocked||!paused} onClick={()=>void run(()=>command('runtime.step_tick'))}>单Tick</button>
   <button disabled={busy||blocked||!paused} onClick={()=>void run(()=>command('runtime.resume',{continuous:true}))}>继续调试</button>
   <button disabled={busy||blocked||!active} onClick={()=>void run(()=>command('runtime.stop'))}>停止调试</button>
  </div>
  <div className="runtime-debug-input">
   <label>语义动作<select aria-label="调试语义动作" value={selected} onChange={e=>setAction(e.target.value)} disabled={busy||blocked||!paused}>{actions.map(a=><option key={a.id} value={a.id}>{a.id}</option>)}</select></label>
   <label>值<input aria-label="调试输入值" type="number" value={value} onChange={e=>setValue(e.target.value)} disabled={busy||blocked||!paused}/></label>
   <button disabled={busy||blocked||!paused||!selected||value.trim()===''||!Number.isFinite(Number(value))} onClick={()=>void run(async()=>{await command('runtime.input',{action:selected,value:Number(value),source:'automation'});await command('runtime.step_tick');})}>输入并单步</button>
   <button disabled={busy||blocked||!paused} onClick={()=>void run(async()=>{const r=await command('runtime.export_input_log',{sessionId:state.sessionId,generation:state.generation,expectedTick:state.tick}) as Receipt;if(live.current){setRecord(r);setReplay(null);}})}>导出输入记录</button>
   <button disabled={busy||blocked||!record||state.status==='running'} onClick={()=>void run(async()=>{const r=await command('runtime.run_replay',{inputLogId:record!.inputLogId}) as Replay;if(live.current)setReplay(r);})}>独立回放记录</button>
   <button disabled={busy||blocked||!active} onClick={()=>void run(async()=>{const r=await command('runtime.read_trace',{components:[]}) as {observation?:unknown;inputAudit?:unknown;sessionId?:string;generation?:number;tick?:number};if(live.current)setTrace(JSON.stringify({sessionId:r.sessionId,generation:r.generation,tick:r.tick,observation:r.observation,inputAudit:r.inputAudit},null,2));})}>读取提交观察</button>
  </div>
  <div className="runtime-debug-identity"><code>会话 {state.sessionId??'未建立'} · 代际 {state.generation??'—'}</code><code>执行修订 {state.executionRevision??'UNAVAILABLE'}</code></div>
  {record&&<p data-debug-record={record.inputLogId}>记录 {record.inputLogId} · {record.ticks} Tick / {record.inputs} 输入 · 来源 {record.projectRevision}</p>}
  {replay&&<p data-debug-replay={replay.status}>回放 {replay.status} · Tick {replay.tick} · 哈希比较 {replay.comparison} · {replay.reportId} · 会话 {replay.sessionId}</p>}
  <p>回放为独立无头验证，不修改活跃游戏；未提供期望哈希时比较为 NOT_RUN，不代表完整物理状态或性能通过。</p>
  {error&&<p role="alert">{error}</p>}
  {(state.diagnostics??[]).map((d,i)=><button className="runtime-debug-diagnostic" key={i} disabled={!d.file} onClick={()=>open(d.file,d.line>0?d.line:undefined,d.column>0?d.column:undefined)}>{d.code} · T{d.tick} · {d.file||'文件不可得'}{d.line>0&&d.column>0?`:${d.line}:${d.column}`:' · 位置不可得（UNAVAILABLE）'} — {d.message}</button>)}
  {trace&&<pre aria-label="提交观察">{trace}</pre>}
  <footer data-debug-capabilities={NATIVE_DEBUG_CAPABILITIES.version}>语句断点与只读局部变量请切换「源码断点」并重新启动。完整调用栈、观察表达式、保状态热更：未实现。原生帧 Profiler：未接入。功能诊断与性能、设备验收分别记录。</footer>
 </div>}</>;
}
