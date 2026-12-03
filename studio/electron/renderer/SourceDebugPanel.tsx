import {WORLD_SAVE,WORLD_LOAD,type WorldSaveResult} from '../../contracts/script-debug-world.ts';
import {SCRIPT_DEBUG_PROGRESS_COMMAND,SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT,SCRIPT_DEBUG_PROGRESS_LOAD_WORLD,validDebugProgressSlot} from '../../contracts/script-debug-progress.ts';
import {SCRIPT_DEBUG_SAVE,SCRIPT_DEBUG_SAVE_COMMAND,type ScriptProgressSaveResult} from '../../contracts/script-debug-save.ts';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {ScriptDebugView} from '../../contracts/script-debug.ts';

export type SourceBreakpointRequest={path:string;line:number;nonce:number};
export function SourceDebugPanel({command,start,open,blocked,request,onView}:{
 command:(name:string,args?:Record<string,unknown>)=>Promise<unknown>;
 start:(world?:boolean)=>Promise<unknown>;open:(path:string,line?:number,column?:number)=>void;blocked:boolean;
 request?:SourceBreakpointRequest;onView?:(view:ScriptDebugView|null)=>void;
}){
 const [view,setView]=useState<ScriptDebugView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[watches,setWatches]=useState('');
 const [worldMode,setWorldMode]=useState(false),[committing,setCommitting]=useState(false),[worldSaved,setWorldSaved]=useState<WorldSaveResult|null>(null);
 const [saving,setSaving]=useState(false),[saved,setSaved]=useState<ScriptProgressSaveResult|null>(null);
 const [slot,setSlot]=useState(''),[loading,setLoading]=useState(false);const loadEpoch=useRef(0);
 const live=useRef(true),callbacks=useRef({command,onView}),consumed=useRef<number|undefined>(undefined);
 useEffect(()=>{callbacks.current={command,onView};},[command,onView]);
 const accept=useCallback((next:ScriptDebugView|null)=>{if(live.current){setView(next);callbacks.current.onView?.(next);}},[]);
 useEffect(()=>{
  live.current=true;let pending=false;
  const poll=async()=>{if(pending)return;pending=true;try{const next=await callbacks.current.command('runtime.script_debug.read') as ScriptDebugView;accept(next);}catch(e){if(String(e).includes('source-debug session'))accept(null);}finally{pending=false;}};
  void poll();const timer=setInterval(()=>void poll(),300);
  return()=>{live.current=false;clearInterval(timer);};
 },[accept]);
 const run=useCallback(async(work:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');try{await work();}catch(e){if(live.current)setError(String(e));}finally{if(live.current)setBusy(false);}},[busy]);
 const identity=()=>({session:view!.snapshot.session,revision:view!.snapshot.revision,stop:view!.snapshot.stop});
 const configure=useCallback(async(configuration:ScriptDebugView['configuration'])=>accept(await command('runtime.script_debug.configure',{session:view!.snapshot.session,revision:view!.snapshot.revision,stop:view!.snapshot.stop,configuration}) as ScriptDebugView),[accept,command,view]);
 const toggle=useCallback(async(path:string,line:number)=>{
  if(!view)throw Error('请先启动源码调试，再在已保存源码的行号旁设置断点。');
  const map=view.modules.find(m=>m.source===path),site=map?.sites.find(s=>s.line===line);
  if(!map||!site)throw Error('这一行没有函数内可执行语句。请选择源码映射中的语句行。');
  const exists=view.configuration.breakpoints.some(b=>b.source===path&&b.site===site.id);
  await configure({...view.configuration,breakpoints:exists?view.configuration.breakpoints.filter(b=>b.source!==path||b.site!==site.id):[...view.configuration.breakpoints,{source:path,sourceHash:map.sourceHash,site:site.id}]});
 },[view,configure]);
 useEffect(()=>{if(!request||request.nonce===consumed.current)return;let current=true;queueMicrotask(()=>{if(!current)return;consumed.current=request.nonce;void run(()=>toggle(request.path,request.line));});return()=>{current=false;};},[request,run,toggle]);
 const snap=view?.snapshot,paused=snap?.state==='paused',editable=paused||snap?.state==='ready';
 return <section className="runtime-debug-panel source-debug-panel" aria-label="源码断点调试" data-script-state={snap?.state??'idle'} data-script-stop={snap?.stop??0}>
  <header><strong>源码断点</strong><span>{blocked?'原生预览占用中，请先停止游戏':`${snap?.state??'未启动'} · Tick ${snap?.tick??0}`}</span></header>
  <p>调试已保存源码。点击编辑器行号左侧设置断点，F9 切换当前行；暂停保留当前调用栈，画面保持上一提交帧。</p>
  {view?.saveEvolution&&<p data-save-evolution-debug={view.saveEvolution.version}>当前版本 {view.saveEvolution.release}：从场景初始状态调试；可从普通预览存档加载进度。可保存最近已提交的玩法进度；不保存暂停栈。</p>}
  <label className="runtime-debug-input"><input type="checkbox" aria-label="完整 World 调试模式" checked={worldMode} disabled={busy||blocked} onChange={e=>setWorldMode(e.target.checked)}/>完整 World 模式（重新启动后生效；在提交边界保存）</label>
  <div className="runtime-debug-actions">
   <button disabled={busy||blocked} onClick={()=>void run(async()=>{if(await start(worldMode)===false)return;setSaved(null);setWorldSaved(null);accept(await command('runtime.script_debug.read') as ScriptDebugView);setWatches('');})}>{view?'重编译并重启源码调试':'开始源码调试'}</button>
   <button disabled={busy||blocked||!(paused||view?.worldDebug&&snap?.state==='ready')} onClick={()=>void run(async()=>accept(await command('runtime.script_debug.continue',identity()) as ScriptDebugView))}>继续到断点</button>
   <button disabled={busy||blocked||!(paused||view?.worldDebug&&snap?.state==='ready')} onClick={()=>void run(async()=>accept(await command('runtime.script_debug.step',identity()) as ScriptDebugView))}>下一条语句</button>
   <button disabled={blocked||!view||(busy&&!loading&&!saving&&!committing)} onClick={()=>{const stop=async()=>{loadEpoch.current++;await command('runtime.stop');accept(null);setLoading(false);};if(loading||saving||committing)void stop().catch(e=>setError(String(e)));else void run(stop);}}>停止源码调试</button>
  </div>
  {view?.saveEvolution&&<div className="runtime-debug-input" aria-label="加载存档进度">
   <label>普通预览存档<input className="source-debug-watches" aria-label="调试加载存档槽位" placeholder="例如 campaign" value={slot} onChange={e=>setSlot(e.target.value)} disabled={busy||blocked}/></label>
   <button disabled={busy||blocked||!editable||!validDebugProgressSlot(slot)} onClick={()=>void run(async()=>{const epoch=++loadEpoch.current;setLoading(true);try{const next=await command(SCRIPT_DEBUG_PROGRESS_COMMAND,{...identity(),version:view.worldDebug?SCRIPT_DEBUG_PROGRESS_LOAD_WORLD:SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT,slot});if(next!==false&&epoch===loadEpoch.current){accept(next as ScriptDebugView);setWatches('');}}finally{if(epoch===loadEpoch.current)setLoading(false);}})}>{loading?'正在加载进度…':'加载存档进度'}</button>
   <button disabled={busy||blocked||!editable||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(slot)} onClick={()=>void run(async()=>{setSaving(true);setSaved(null);try{const result=await command(SCRIPT_DEBUG_SAVE_COMMAND,{...identity(),version:SCRIPT_DEBUG_SAVE,slot,write:'replace'});if(result!==false&&live.current)setSaved(result as ScriptProgressSaveResult);}catch(e){if(String(e).includes('TIMEOUT')||String(e).includes('UNCONFIRMED'))throw Error(`保存结果未确认，请检查槽位后再重试。${String(e)}`);throw e;}finally{if(live.current)setSaving(false);}})}>{saving?'正在保存进度…':'保存已提交进度'}</button>
   <span>加载只读原档并重开目标场景。保存仅含最近已提交的玩法进度，原子替换同名槽位；不含暂停 Tick 的临时修改或调用栈。停止会取消准备，已开始写入则等待结果。</span>
  </div>}
  {view?.worldDebug&&<div className="runtime-debug-input" aria-label="完整 World 存档">
   <button disabled={busy||blocked||!paused} onClick={()=>void run(async()=>{const epoch=++loadEpoch.current;setCommitting(true);try{const next=await command('runtime.script_debug.commit_tick',identity());if(epoch===loadEpoch.current)accept(next as ScriptDebugView);}finally{setCommitting(false);}})}>完成当前 Tick</button>
   <button disabled={busy||blocked||snap?.state!=='ready'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(slot)} onClick={()=>void run(async()=>{setSaving(true);setWorldSaved(null);try{const result=await command('runtime.script_debug.save_world',{...identity(),version:WORLD_SAVE,slot,write:'replace'});if(result!==false&&live.current)setWorldSaved(result as WorldSaveResult);}catch(e){if(String(e).includes('TIMEOUT')||String(e).includes('UNCONFIRMED'))throw Error(`保存结果未确认，请检查槽位后再重试。${String(e)}`);throw e;}finally{if(live.current)setSaving(false);}})}>保存完整 World</button>
   <button disabled={busy||blocked||!editable||!validDebugProgressSlot(slot)} onClick={()=>void run(async()=>{const epoch=++loadEpoch.current;setLoading(true);try{const next=await command('runtime.script_debug.load_world',{...identity(),version:WORLD_LOAD,slot});if(next!==false&&epoch===loadEpoch.current){accept(next as ScriptDebugView);setWatches('');}}finally{if(epoch===loadEpoch.current)setLoading(false);}})}>恢复完整 World</button>
   <span>“完成当前 Tick”会运行剩余代码与模拟并产生正常游戏效果。保存仅在成功提交后可用，替换同名槽位。World 恢复要求同版本精确源码，保留存档 Tick，重建调试会话；暂停栈、局部变量和瞬态显示历史不恢复。</span>
  </div>}
  {worldSaved&&<p data-debug-world-save={worldSaved.receipt.version}>已保存完整 World {worldSaved.receipt.slot}：Tick {worldSaved.receipt.capturedTick}，版本 {worldSaved.receipt.identity.release}。暂停栈未保存。{worldSaved.sessionActive?'当前提交边界保持。':'会话已停止，写入已确认。'}</p>}
  {view?.worldLoad&&<p data-debug-world-load={view.worldLoad.version}>已恢复完整 World {view.worldLoad.slot}：存档 Tick {view.worldLoad.tick}，新调试会话与调用栈；原档未改写。</p>}
  {saved&&<p data-debug-progress-save={saved.receipt.version}>已保存 {saved.receipt.slot}：提交 Tick {saved.receipt.capturedTick}，版本 {saved.receipt.identity.release}。只保存玩法进度，加载时世界与时钟重开。{saved.sessionActive?'当前停点和调用栈保持。':'调试会话已停止，存档写入已确认。'}</p>}
  {view?.progressLoad&&<p data-debug-progress-load={view.progressLoad.version}>已载入 {view.progressLoad.slot}：{view.progressLoad.from.release} → {view.progressLoad.to.release}，场景 {view.progressLoad.to.scene_key??view.progressLoad.to.scene_id}。保留玩法进度，世界和时钟从初态重开；原档未改写。</p>}
  {snap&&<div className="runtime-debug-identity"><code>会话 {snap.session} · 修订 {snap.revision} · 停点 {snap.stop}</code><code>系统 {snap.system??'—'} · 模块 {snap.module??'—'} · 对象 {snap.object??'—'} · 实例代际 {snap.generation??'—'} · {snap.handler??'—'}</code></div>}
  {snap?.site&&<button className="runtime-debug-diagnostic" onClick={()=>open(snap.source!,snap.site!.line,snap.site!.column)}>{paused?'暂停位置':'上次停点'} {snap.source}:{snap.site.line}:{snap.site.column} · {snap.site.functionName}</button>}
  <div className="runtime-debug-input"><label>观察变量<input className="source-debug-watches" aria-label="只读观察变量名" placeholder="留空显示所有局部变量" value={watches} onChange={e=>setWatches(e.target.value)} disabled={busy||!editable}/></label><button disabled={busy||!editable} onClick={()=>void run(()=>configure({...view!.configuration,watches:watches.split(',').map(s=>s.trim()).filter(Boolean)}))}>应用变量筛选</button><span>变量名以逗号分隔，下次停点生效</span></div>
  {!!view?.configuration.breakpoints.length&&<ul aria-label="已绑定源码断点">{view.configuration.breakpoints.map(b=>{const map=view.modules.find(m=>m.source===b.source)!;const site=map.sites.find(s=>s.id===b.site)!;return <li key={`${b.source}:${b.site}`}><button onClick={()=>open(b.source,site.line,site.column)}>{b.source}:{site.line}:{site.column}</button><button disabled={busy||!editable} onClick={()=>void run(()=>toggle(b.source,site.line))}>移除断点</button></li>;})}</ul>}
  {snap?.variables&&<div className="source-debug-values"><table aria-label="只读局部变量"><thead><tr><th>变量</th><th>类型</th><th>只读值</th></tr></thead><tbody>{snap.variables.map(v=><tr key={v.name}><td><code>{v.name}</code></td><td>{v.kind}</td><td>{v.value===undefined?v.reason??'—':JSON.stringify(v.value)}</td></tr>)}</tbody></table></div>}
  {!!snap?.omitted&&<p>快照容量已满，省略 {snap.omitted} 个值。</p>}
  {error&&<p role="alert">{error}</p>}
  <footer>单步到下一条实际执行语句，可能进入函数。对象、数组和函数仅显示类型；不执行观察表达式。源码改动后需重启；完整调用栈、跨场景调试、保状态热更及原生帧 Profiler 尚未接入。性能和设备验收独立。</footer>
 </section>;
}
