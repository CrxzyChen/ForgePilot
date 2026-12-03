import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-studio-gpu-pass-observer',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-gpu-pass-observer/run-'));
const files:string[]=[];
const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
const observer=resolve('studio/electron/renderer/webgl-gpu-pass-observer.ts').replaceAll('\\','/');
const renderer=save('renderer.ts',`import{WebGlGpuPassObserver}from${JSON.stringify(observer)};
window.run=async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},reject=(f,text)=>{let error;try{f()}catch(e){error=String(e)}check(error&&error.includes(text),'Expected '+text+', got '+error)};
 const gl=document.querySelector('canvas').getContext('webgl2'),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');check(ext,'Actual timer unavailable');
 const owned=new Set(),create=gl.createQuery.bind(gl),remove=gl.deleteQuery.bind(gl),params=gl.getQueryParameter.bind(gl),device=gl.getParameter.bind(gl),lost=gl.isContextLost.bind(gl);
 let last;gl.createQuery=()=>{last=create();if(last)owned.add(last);return last};gl.deleteQuery=q=>{check(owned.has(q),'Double delete');owned.delete(q);return remove(q)};
 const next=()=>new Promise(requestAnimationFrame),wait=async query=>{for(let i=0;i<300;i++){await next();if(params(query,gl.QUERY_RESULT_AVAILABLE))return}throw Error('Actual query never available')};
 const clear=()=>{gl.clearColor(.25,.5,.75,1);gl.clear(gl.COLOR_BUFFER_BIT)};
 const cases=[],o=new WebGlGpuPassObserver(gl);o.begin(1);clear();o.end();let committed=false;
 o.present(1,()=>{check(o.report().samples.length===0,'Sample before commit');committed=true});await wait(last);
 const first=o.report();check(committed&&first.samples.length===1&&first.created===1&&first.deleted===1&&owned.size===0,'Actual completion/lifetime mismatch');
 check(first.samples[0].tick===1&&first.samples[0].submissions===1&&Number.isFinite(first.samples[0].nanoseconds),'Sample metadata invalid');first.samples[0].tick=999;check(o.report().samples[0].tick===1,'Mutable returned sample');cases.push('actualCompletionAndMetadata','detachedSamples');
 reject(()=>o.begin(-1),'TICK');reject(()=>o.end(),'OWNERSHIP');reject(()=>o.present(1),'PRESENT_INVALID');cases.push('negativeAndStateValidation');
 o.begin(2);reject(()=>o.begin(3),'FRAME_INCOMPLETE');o.abort();check(owned.size===0&&!gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY),'Active cancel retained query');cases.push('activeCancel');
 o.begin(3);clear();o.end();o.abort();check(owned.size===0,'Ended cancel retained query');cases.push('endedCancel');
 const foreign=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,foreign);reject(()=>o.begin(4),'TARGET_BUSY');gl.endQuery(ext.TIME_ELAPSED_EXT);gl.deleteQuery(foreign);cases.push('foreignTargetOwnership');
 gl.createQuery=()=>null;reject(()=>o.begin(5),'ALLOCATION');gl.createQuery=()=>{last=create();if(last)owned.add(last);return last};check(owned.size===0,'Failed allocation retained query');cases.push('allocationFailure');
 o.begin(6);clear();o.end();reject(()=>o.present(1,()=>{throw Error('commit failure')}),'commit failure');o.abort();check(o.report().samples.length===1&&owned.size===0,'Failed commit eligible');cases.push('commitFailureNotSampled');
 const p=new WebGlGpuPassObserver(gl);gl.getQueryParameter=(q,name)=>name===gl.QUERY_RESULT_AVAILABLE?false:params(q,name);
 for(let i=0;i<16;i++){p.begin(i);clear();p.end();p.present(1)}reject(()=>p.begin(17),'BUDGET');check(owned.size===16,'Pending pressure changed bound');gl.getQueryParameter=params;p.dispose();check(owned.size===0,'Pending teardown leaked');cases.push('actual16PendingPressure');
 const invalid=new WebGlGpuPassObserver(gl);invalid.begin(1);clear();invalid.end();invalid.present(1);await wait(last);
 gl.getQueryParameter=(q,name)=>name===gl.QUERY_RESULT?NaN:params(q,name);reject(()=>invalid.report(),'RESULT_INVALID');gl.getQueryParameter=params;check(invalid.report().samples.length===0&&owned.size===0,'Invalid result survived');invalid.dispose();cases.push('invalidResult');
 const disjoint=new WebGlGpuPassObserver(gl);disjoint.begin(1);clear();disjoint.end();disjoint.present(1);
 gl.getParameter=name=>name===ext.GPU_DISJOINT_EXT?true:device(name);reject(()=>disjoint.report(),'DISJOINT');gl.getParameter=device;check(disjoint.report().samples.length===0&&owned.size===0,'Disjoint result survived');disjoint.dispose();cases.push('disjointInjectionInvalidates');
 const missing=new WebGlGpuPassObserver(gl);missing.begin(1);clear();missing.end();missing.present(1);
 gl.isContextLost=()=>true;reject(()=>missing.report(),'DEVICE_LOST');gl.isContextLost=lost;check(missing.report().samples.length===0&&owned.size===0,'Device invalidation leaked');missing.dispose();cases.push('deviceFailureInjectionNotDeviceRecovery');
 o.dispose();o.dispose();reject(()=>o.begin(7),'DISPOSED');check(owned.size===0,'Disposed observer leaked');cases.push('disposeAndUnavailableState');
 const full=new WebGlGpuPassObserver(gl);
 for(let i=0;i<4096;i++){
  if(i%8===0)for(let tries=0;full.report().pending>=8;tries++){check(tries<300,'Pending never drains');await next()}
  full.begin(i);clear();full.end();full.present(1);
 }
 for(let tries=0;full.report().pending;tries++){check(tries<300,'Final pending never drains');await next()}
 check(full.report().samples.length===4096,'Fixed sample workload incomplete');reject(()=>full.begin(4096),'BUDGET');full.dispose();check(owned.size===0,'Sample capacity teardown leaked');cases.push('actual4096SampleCapacity');
 return{status:'PASS',cases,ownedAfterTeardown:owned.size,actualDevice:gl.getParameter(gl.VERSION),scope:'Actual GPU query owner/lifetime, injected negatives and clear samples only. No main3D GPU budget or device recovery qualification.'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(output,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>');
const result=join(output,'gpu.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('window.run().catch(error=>({status:"FAIL",error:String(error),stack:error.stack}))')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','studio-gpu-pass-observer','ACTUAL_GPU_QUERY_MECHANISM_NOT_RENDER_QUALIFICATION',[{
 id:'real-query-lifetime-capacity-and-negative-state-machine',run(){
  const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:120000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
  assert(!run.error);assert.equal(run.status,0,readFileSync(result,'utf8'));const receipt=JSON.parse(readFileSync(result,'utf8'));
  assert.equal(receipt.status,'PASS');assert.equal(receipt.cases.length,14);assert.equal(receipt.ownedAfterTeardown,0);return receipt;
 }
}],['scripts/engine/check-r15-studio-gpu-pass-observer.ts','docs/design/R15-STUDIO-GPU-PASS-TIMING-CONTRACT.json',
 ...Object.keys(deps.metafile!.inputs).filter(path=>!path.startsWith('artifacts'))],()=>files);
