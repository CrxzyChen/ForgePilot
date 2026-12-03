import{join,resolve}from'node:path';import{mkdirSync,writeFileSync}from'node:fs';
/** Passive fixture instrumentation only. Every wrapper preserves original
 * receiver/arguments/return/error. No alternative protocol or SDK implementation. */
export function liveCostDiagnostic(output:string,files:string[]){
 const path=(p:string)=>JSON.stringify(resolve(p).replaceAll('\\','/'));
 const save=(name:string,body:string)=>{const p=join(output,name);mkdirSync(join(p,'..'),{recursive:true});writeFileSync(p,body);files.push(p);return p;};
 const common=`const costs={version:'r15-live-inline-cost/1',stages:{},observerMs:0,truncated:false},sourceOf=value=>Number.isSafeInteger(value)&&value>=0?value:undefined;
function record(stage,start,tick,status,scope){const endedAtMs=performance.now(),elapsedMs=endedAtMs-start,s=costs.stages[stage]??={rows:[],startup:[],calls:0,totalMs:0,omittedStartup:0};s.calls++;s.totalMs+=elapsedMs;const row={stage,tick,startedAtMs:start,endedAtMs,elapsedMs,status,scope};if(tick!==undefined&&tick>=120&&tick<720){if(s.rows.length>=2048)costs.truncated=true;else s.rows.push(row)}else if(tick===undefined||tick<120){if(s.startup.length<64)s.startup.push(row);else s.omittedStartup++;}return row;}
function inline(target,name,stage,tick){const original=target[name];if(typeof original!=='function')throw Error('COST_METHOD_MISSING '+stage);target[name]=function(...args){const start=performance.now();let value,status='FAILED';try{value=original.apply(this,args);status='RETURNED';return value}finally{record(stage,start,sourceOf(tick.call(this,args,value)),status,'INLINE_CALLBACK_WALL_NOT_OS_CPU')}}}
function awaited(target,name,stage,tick){const original=target[name];if(typeof original!=='function')throw Error('COST_METHOD_MISSING '+stage);target[name]=async function(...args){const start=performance.now();let value,status='FAILED';try{value=await original.apply(this,args);status='RETURNED';return value}finally{record(stage,start,sourceOf(tick.call(this,args,value)),status,'ASYNC_WALL_INCLUDES_NATIVE_QUEUE_WAIT_NOT_EXCLUSIVE_CPU')}}}
`;
 const worker=save('native-session-worker/diagnostic-entry.ts',`import{writeFileSync}from'node:fs';import{threadId}from'node:worker_threads';
import{NativeProjectSession}from${path('studio/workspace/project-session-service.ts')};import{NativeRenderEncoder}from${path('studio/presentation/native-render-bridge.ts')};
import{NativeProjectSession as RuntimeProjectSession}from${path('studio/runtime-host/native-project-session.ts')};import{NativeRuntimeClient}from${path('studio/runtime-host/adapters/native-runtime-client.ts')};
${common}
const originalRecord=record;let recorded=0;const flush=()=>{const start=performance.now();writeFileSync(${JSON.stringify(join(output,'worker-cost.json'))},JSON.stringify({...costs,pid:process.pid,threadId,scope:'Passive normal worker entry/source120..719; inline wall and async wall are not additive CPU. Periodic file observation overhead separate.'}));costs.observerMs+=performance.now()-start};
record=function(...args){const row=originalRecord(...args);if(++recorded%64===0)flush();return row};
awaited(NativeProjectSession,'open','worker.project.open',()=>undefined);
awaited(RuntimeProjectSession.prototype,'advanceForHost','worker.project.advanceForHost',function(){return this.tick});
inline(RuntimeProjectSession.prototype,'renderSnapshot','worker.renderSnapshot',function(){return this.tick});
inline(NativeRenderEncoder.prototype,'encode','worker.renderPatch.encode',args=>args[0]?.controller?.observation?.tick);
for(const method of ['request','requestDecoded']){
 const nativeRequest=NativeRuntimeClient.prototype[method];
 NativeRuntimeClient.prototype[method]=async function(...args){const began=performance.now(),before=this.work,request=args[0],tick=sourceOf(request?.request?.expected_tick);let value,status='FAILED';try{value=await nativeRequest.apply(this,args);status='RETURNED';return value}finally{const after=this.work,row=record('worker.native.request.'+String(request?.op??'unknown'),began,tick,status,'ASYNC_NATIVE_REQUEST_WALL_AND_CLIENT_INTERVAL_BYTES_NOT_EXCLUSIVE_CPU');row.method=method;row.dispatchedBytes=after.dispatchedBytes-before.dispatchedBytes;row.receivedBytes=after.receivedBytes-before.receivedBytes;row.dispatchedRequests=after.dispatchedRequests-before.dispatchedRequests;}};
}
process.on('exit',flush);
await import(${path('studio/workspace/runtime-session-worker.ts')});
`);
 const mainImport=`import{NativeSessionHost}from${path('studio/workspace/session-host-service.ts')};import{NativeStudioRuntime}from${path('studio/workspace/runtime-control-service.ts')};import{NativeRenderDecoder}from${path('studio/presentation/native-render-bridge.ts')};import{RuntimePublicationEncoder}from${path('studio/workspace/native-runtime-publication.ts')};`;
 const mainSetup=`${common}
const opened=NativeSessionHost.open;NativeSessionHost.open=async function(...args){const start=performance.now();let host,status='FAILED';try{host=await opened.apply(this,args);status='RETURNED';for(const name of['advance','advanceSummary'])awaited(host,name,'main.host.'+name,function(){return this.tick});return host}finally{record('main.host.open',start,sourceOf(host?.tick),status,'ASYNC_WALL_INCLUDES_WORKER_NATIVE_OPEN_NOT_EXCLUSIVE_CPU')}};
inline(NativeStudioRuntime.prototype,'summary','main.runtime.summary',(_args,value)=>value?.tick);
inline(NativeRenderDecoder.prototype,'apply','main.renderPatch.decode',args=>args[1]?.tick);
inline(RuntimePublicationEncoder.prototype,'encode','main.publication.encode',args=>args[0]?.tick);
awaited(ModelImportPreviewRequests.prototype,'animationResource','main.resource.queuedAnimation',()=>undefined);
awaited(StudioCommandRegistry.prototype,'readAnimationResourcePreview','main.resource.animationWorker',()=>undefined);
`;
 return{worker,mainImport,mainSetup,sendBegin:"const sendStarted=performance.now();",sendEnd:"record('main.publication.ipcSend',sendStarted,sourceOf(update.runtime.tick),'RETURNED','INLINE_IPC_SERIALIZATION_WALL_NOT_OS_CPU');",mainReport:"const liveCostDiagnostic={...costs,scope:'Passive main original methods; actual source120..719. Inline/async durations and nesting remain distinct, no default qualification.'};save('main-cost',liveCostDiagnostic);"};
}
