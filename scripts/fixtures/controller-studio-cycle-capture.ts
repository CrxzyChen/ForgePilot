import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

/** Diagnostic extension only. The original default harness and production are
 * unchanged; generated entry points keep their normal owner and resource ports. */
export async function captureControllerStudioCycles(output:string,root:string,files:string[]){
 const sourcePath='scripts/fixtures/controller-live-viewport-capture.ts';
 let body=readFileSync(sourcePath,'utf8');
 const rendererHook=" if(diagnostic){\n  let body=readFileSync(renderer,'utf8');";
 assert.equal(body.split(rendererHook).length,2);
 body=body.replace(rendererHook,` const cycleRenderer=readFileSync(renderer,'utf8'),cycleNeedle='window.liveFinish=';
 assert.equal(cycleRenderer.split(cycleNeedle).length,2);
 writeFileSync(renderer,cycleRenderer.replace(cycleNeedle,\`window.liveCycleProgress=()=>({...window.liveProgress(),session:current?.sessionId,generation:current?.generation,localPresentations:canvas()?webGlSelectedAnimationWork(canvas())?.cadence.presentedFrames??0:0,viewportMounted:Boolean(canvas()),gpuObjects:owned.size});
window.liveCycleIdle=async()=>{for(let i=0;i<8;i++)await next();await new Promise(r=>setTimeout(r,500));return window.liveCycleProgress()};
\`+cycleNeedle));
`+rendererHook);
 const mainHook=' if(inputAnchor){';assert.equal(body.split(mainHook).length,2);
 const cycleMain=`const survivors=identities.filter(i=>i.role!=='release:runtime'),cycles=[];
const cycleProgress=()=>w.webContents.executeJavaScript('window.liveCycleProgress()');
const waitFull=async()=>{let full;do{full=await cycleProgress();if(full.failure||full.truncated||Date.now()>deadline)throw Error('CYCLE_FULL_FAILED '+JSON.stringify(full));if(full.tick>=720&&full.localPresentations>=720)return full;await delay(100)}while(true)};
const releaseCycle=async(runtimeIdentity,index,full)=>{
 const stoppedAt=performance.now();await owner.executeNativeLive('runtime.stop',{});const stopCommandMs=performance.now()-stoppedAt;
 const idle=await w.webContents.executeJavaScript('window.liveCycleIdle()'),releasedMs=performance.now()-stoppedAt;
 if(idle.viewportMounted||idle.gpuObjects!==0||idle.status!=='stopped')throw Error('CYCLE_RELEASE_FAILED '+JSON.stringify(idle));
 const afterRuntimeExit=await observeWindowProcesses([runtimeIdentity],false);if(afterRuntimeExit.processes[0].status!=='NOT_RUN'||afterRuntimeExit.processes[0].rssBytes!==undefined)throw Error('CYCLE_NATIVE_STILL_PRESENT');
 const os=await observeWindowProcesses(survivors,false),summary=summarizeWindowObservation(os);if(summary.processStatus!=='MEASURED')throw Error('CYCLE_SURVIVOR_IDENTITY_UNAVAILABLE');
 return{index,full,runtimeIdentity,idle,stopCommandMs,releasedMs,afterRuntimeExit,os,summary};
};
const warmFull=await waitFull(),profile=await w.webContents.executeJavaScript('window.liveFinish()'),baseline=await releaseCycle(identities.at(-1),-1,warmFull);
for(let index=0;index<3;index++){
 await owner.executeAsync('runtime.start',{ticks:1,seed:1501,continuous:true});let running;do{running=await cycleProgress();if(running.failure||Date.now()>deadline)throw Error('CYCLE_REOPEN_FAILED');if(running.status==='running'&&running.viewportMounted&&running.localPresentations>0)break;await delay(50)}while(true);
 const trace=await owner.executeNativeLive('runtime.read_trace',{components:[]});if(!trace.hostPid)throw Error('CYCLE_NATIVE_PID_MISSING');const runtimeIdentity=await ownedProcessIdentity(trace.hostPid,'release:runtime'),full=await waitFull();
 cycles.push(await releaseCycle(runtimeIdentity,index,full));save('cycle-progress',{baseline,cycles});
}
const release=await w.webContents.executeJavaScript('window.liveRelease()');if(release.owned!==0)throw Error('CYCLE_FINAL_GPU_LEAK');
save('studio',{status:'PASS',profile,identities,survivors,baseline,cycles,sent,calls,responses,consoleErrors,release,scope:'Same surviving default owner/window identities; one warmed full session and three full720source/720actual-frame stop/reopen cycles. No forced GC, no renderer reload or private cache clear.'});off();owner.dispose();w.close();app.exit(0);`;
 body=body.replace(mainHook,` const cycleMain=readFileSync(main,'utf8'),begin=cycleMain.indexOf('for(const milestone of[160'),end=cycleMain.indexOf(${JSON.stringify("}catch(error){save('studio-failure'")});
 assert(begin>=0&&end>begin);
 writeFileSync(main,cycleMain.slice(0,begin)+${JSON.stringify(cycleMain+'\n')}+cycleMain.slice(end));
`+mainHook);
 const module=join(output,'cycle-harness.mjs');
 await build({stdin:{contents:body,loader:'ts',resolveDir:resolve(dirname(sourcePath))},outfile:module,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});files.push(module);
 const fixture=await import(pathToFileURL(module).href);
 return fixture.captureLiveControllerViewport(output,root,files);
}
