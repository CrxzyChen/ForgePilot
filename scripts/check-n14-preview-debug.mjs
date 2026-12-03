import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {composeProject} from '../studio/project/template-composer.ts';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {NativePreviewService} from '../studio/workspace/native-preview-service.ts';
import {NativeCompileError} from '../studio/contracts/native-compile-error.ts';
import {copyNativePreviewDiagnostics} from '../studio/contracts/native-preview-diagnostics.ts';
import {previewCompileDiagnostics} from '../studio/workspace/native-preview-diagnostics.ts';
import {NATIVE_DEBUG_CAPABILITIES,NATIVE_DEBUG_UNAVAILABLE} from '../studio/contracts/native-debug-capabilities.ts';
import {nativeMcpClient} from './r10/native-mcp-client.ts';
import {previewDebugManifest,previewDebugModule} from './n14-preview-debug-source.ts';
const out=resolve(process.argv[2]);mkdirSync(out,{recursive:true});const root=join(out,'project');mkdirSync(root);
composeProject({destination:root,templateRoot:resolve('templates'),name:'N14 Debug',namespace:'n14-debug',engineVersion:'0.4.0-preview.1',preset:'empty-2d'});
const manifest=previewDebugManifest(JSON.parse(readFileSync(join(root,'scripts/runtime.json'))));writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify(manifest,null,2)+'\n');writeFileSync(join(root,'scripts/debug.ts'),previewDebugModule);
const exe=n=>resolve('target/debug',n+(process.platform==='win32'?'.exe':''));
const options={projectRoot:root,kernelCliPath:exe('kernelctl'),worldRuntimePath:exe('game-runtime'),playerExecutablePath:exe('ai-game-player'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),runtimeOwner:'studio-runtime-owner/1',runtimeExecution:'native-run-loop/1'};
const registry=new StudioCommandRegistry(options),service=new NativePreviewService({...options,executable:options.playerExecutablePath});
const checks=[],records={};const call=async(c,a={})=>(await registry.executeAsync(c,a)).data;
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
try{
 const row={path:'scripts/debug.ts',code:'TS1005',message:'缺少 }',severity:'error',source:'typescript',location:{status:'AVAILABLE',line:2,column:3,endLine:2,endColumn:4}};
 const d=previewCompileDiagnostics(new NativeCompileError(row.path,['original'],[row]));assert.equal(d.status,'COMPLETE');assert.equal(d.rows[0].line,2);assert(Object.isFrozen(d.rows[0]));
 assert.equal(previewCompileDiagnostics(new NativeCompileError(row.path,['original'],[{...row,message:'x'.repeat(5000)}])).status,'OMITTED_OVER_BUDGET');
 assert.equal(previewCompileDiagnostics(new NativeCompileError(row.path,['original'],Array(17).fill(row))).status,'OMITTED_OVER_BUDGET');
 for(const value of [{...d,rows:[{...d.rows[0],line:0}]},{...d,status:'OMITTED_INVALID'},{...d,extra:true}])assert.throws(()=>copyNativePreviewDiagnostics(value));
 checks.push('bounded-compiler-diagnostic-copy-location-omission-and-negative-controls');
 const initial=registry.runtimeSnapshot();for(const name of NATIVE_DEBUG_UNAVAILABLE)await assert.rejects(call(name),e=>e.code==='NATIVE_STUDIO_COMMAND_UNSUPPORTED');assert.deepEqual(registry.runtimeSnapshot(),initial);checks.push('unsupported-commands-retain-original-error-without-runtime-publication');
 const client=nativeMcpClient(root,undefined,process.execPath,{command:process.execPath,args:[resolve('studio/server/engine-mcp-server.ts'),'--project',root],env:{AIGAME_STUDIO_KERNEL_CLI:options.kernelCliPath,AIGAME_STUDIO_WORLD_RUNTIME:options.worldRuntimePath,AIGAME_STUDIO_GAME_RUNTIME:options.playerExecutablePath}});
 try{const tools=await client.listTools();for(const name of NATIVE_DEBUG_UNAVAILABLE)assert(tools.tools.find(t=>t.name===name).description.includes('UNAVAILABLE'));const caps=await client.call('capabilities.list',{});assert.deepEqual(caps.hostDebug,NATIVE_DEBUG_CAPABILITIES);assert(!caps.runtimeSdk.operations.some(o=>/breakpoint|watch|hot_reload/.test(o.name??o.id??'')));for(const name of NATIVE_DEBUG_UNAVAILABLE){const r=await client.call(name,name.endsWith('.set')?name.includes('watch')?{path:'scene.foo'}:{id:'debug:test'}:name.includes('watch')?{path:'scene.foo'}:name.endsWith('remove')?{id:'debug:test'}:{},true);records[name]=r;}}finally{await client.close();}
 checks.push('real-MCP-discovery-rejections-and-unchanged-guest-SDK-boundary');
 writeFileSync(join(root,'scripts/debug.ts'),'export const debugSystem = { onFixedUpdate( {\n');
 await assert.rejects(service.execute('player.preview.start',{}),e=>e.code==='NATIVE_COMPILE_FAILED');const failure=service.snapshot();assert.equal(failure.status,'failed');assert(failure.processRetired&&!failure.forced);assert.equal(failure.diagnostics.status,'COMPLETE');assert(failure.projectRevision);assert(failure.diagnostics.rows.every(r=>r.file==='scripts/debug.ts'&&r.locationStatus==='AVAILABLE'&&r.line>0));assert(Buffer.byteLength(JSON.stringify(failure))<8192);records.compile=failure;
 writeFileSync(join(root,'scripts/debug.ts'),previewDebugModule);checks.push('real-preview-preparation-preserves-compile-source-and-retires-worker');
 const source={version:'studio-source-handoff/1',projectRoot:root,files:[{path:'scripts/debug.ts',hash:sha(join(root,'scripts/debug.ts'))}]};
 await assert.rejects(call('runtime.start',{source:{...source,files:[{...source.files[0],hash:'0'.repeat(64)}]},ticks:1,continuous:false,recordInputs:true}),e=>e.code==='SOURCE_HANDOFF_STALE');
 const state=await call('runtime.start',{source,ticks:1,continuous:false,recordInputs:true});assert.equal(state.status,'paused');assert.equal(state.tick,1);
 await call('runtime.input',{action:'input:primary-action',value:2,source:'automation'});const step=await call('runtime.step_tick');assert.equal(step.tick,state.tick+1);
 const trace=await call('runtime.read_trace',{components:[]});assert(trace.observation&&trace.sessionId===state.sessionId);records.trace=trace;
 const record=await call('runtime.export_input_log',{sessionId:step.sessionId,generation:step.generation,expectedTick:step.tick});assert.equal(record.inputs,1);assert.equal(record.ticks,2);records.record=record;
 const replay=await call('runtime.run_replay',{inputLogId:record.inputLogId});assert.equal(replay.status,'completed');assert.equal(replay.comparison,'NOT_RUN');assert.equal(replay.passed,false);assert.equal(replay.tick,step.tick);assert.notEqual(replay.sessionId,step.sessionId);assert.equal(registry.runtimeSnapshot().sessionId,step.sessionId);records.replay=replay;
 checks.push('source-guard-single-tick-record-export-independent-replay-without-false-hash-pass');
 writeFileSync(join(root,'scripts/debug.ts'),previewDebugModule+'\n// source change\n');await assert.rejects(call('runtime.run_replay',{inputLogId:record.inputLogId}),e=>e.code==='NATIVE_INPUT_LOG_REVISION_CONFLICT');writeFileSync(join(root,'scripts/debug.ts'),previewDebugModule);
 const abort=new AbortController();abort.abort();await assert.rejects(registry.executeAsync('runtime.run_replay',{inputLogId:record.inputLogId},{signal:abort.signal}));
 const restarted=await call('runtime.restart',{ticks:1,continuous:false,recordInputs:true});assert.notEqual(restarted.sessionId,state.sessionId);assert.equal(restarted.tick,1);
 await call('runtime.input',{action:'input:primary-action',value:99,source:'automation'});try{await call('runtime.step_tick')}catch{}
 const bad=registry.runtimeSnapshot();assert.equal(bad.status,'failed');assert(bad.diagnostics.length);assert(bad.diagnostics.every(d=>d.line===0&&d.column===0));records.gameplay=bad;await call('runtime.stop');checks.push('replay-source-conflict-cancel-recompile-reset-and-real-gameplay-failure-location-unavailable');
 await call('runtime.restart',{ticks:1,continuous:false});
 const retirement=registry.retireRuntimeSessions();assert.equal(retirement,registry.retireRuntimeSessions());
 await assert.rejects(call('runtime.start'),e=>e.code==='WORKSPACE_CLOSED');await retirement;
 registry.dispose();checks.push('workspace-awaits-active-controlled-owner-retirement-and-refuses-late-commands');
 const preparing=new StudioCommandRegistry(options);
 try{const start=preparing.executeAsync('runtime.start',{ticks:1,continuous:false});const settled=start.then(()=>({status:'fulfilled'}),e=>({status:'rejected',code:e.code}));await preparing.retireRuntimeSessions();records.preparing=await settled;await assert.rejects(preparing.executeAsync('runtime.start',{}),e=>e.code==='WORKSPACE_CLOSED');checks.push('workspace-retirement-during-controlled-preparation');}finally{preparing.dispose();}
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',root,checks,records,scope:'Functional diagnostics, not performance, physical input or full solver replay qualification.'},null,2));console.log(JSON.stringify({status:'PASS',out,checks:checks.length}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',checks,records,error:String(error),stack:error.stack},null,2));throw error;}
finally{await service.dispose();registry.dispose();}
