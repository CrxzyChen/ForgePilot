import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';
import {referenceMachine} from './reference-machine.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
mkdirSync('artifacts/engine-functional/r15-studio-gpu-timer-capability',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-gpu-timer-capability/run-'));
const files:string[]=[];
const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
const html=save('index.html',`<canvas width="64" height="64"></canvas><script>
window.run=async()=>{
 const gl=document.querySelector('canvas').getContext('webgl2');if(!gl)throw Error('Actual WebGL2 unavailable');
 const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
 const device={version:gl.getParameter(gl.VERSION),renderer:gl.getParameter(gl.RENDERER),vendor:gl.getParameter(gl.VENDOR)};
 if(!ext)return{status:'PASS',available:false,device,qualification:'NOT_RUN_NO_DEVICE_TIMER',cpuFallback:false};
 const query=gl.createQuery();if(!query)throw Error('Actual GPU query allocation unavailable');
 let active=false;
 try{
  gl.beginQuery(ext.TIME_ELAPSED_EXT,query);active=true;gl.clearColor(.25,.5,.75,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.endQuery(ext.TIME_ELAPSED_EXT);active=false;
  for(let i=0;i<300;i++){
   await new Promise(requestAnimationFrame);
   if(gl.getParameter(ext.GPU_DISJOINT_EXT))throw Error('Actual GPU timer disjoint');
   if(gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)){
    const nanoseconds=gl.getQueryParameter(query,gl.QUERY_RESULT);if(!Number.isFinite(nanoseconds)||nanoseconds<0)throw Error('Invalid actual GPU timestamp');
    gl.deleteQuery(query);return{status:'PASS',available:true,device,nanoseconds,milliseconds:nanoseconds/1e6,queryLiveAfterDelete:gl.isQuery(query),scope:'Actual64px clear capability only, not main renderer GPU qualification',cpuFallback:false};
   }
  }
  throw Error('Actual GPU timestamp unavailable within300 RAF polls');
 }finally{if(active)gl.endQuery(ext.TIME_ELAPSED_EXT);if(gl.isQuery(query))gl.deleteQuery(query);}
};</script>`);
const result=join(output,'gpu.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();const r=await w.webContents.executeJavaScript('window.run()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','studio-gpu-timer-capability','ACTUAL_DEVICE_CAPABILITY_ONLY_NOT_RENDER_QUALIFICATION',[{
 id:'current-reference-device-timer-query-availability-and-real-clear-sample',run(){
  assert.equal(referenceMachine().id,contract.budgets.referenceMachineId);
  const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:30000});
  save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
  assert(!run.error);assert.equal(run.status,0,readFileSync(result,'utf8'));
  const receipt=JSON.parse(readFileSync(result,'utf8'));assert.equal(receipt.status,'PASS');assert.equal(receipt.cpuFallback,false);
  if(receipt.available){assert(Number.isFinite(receipt.nanoseconds)&&receipt.nanoseconds>=0);assert.equal(receipt.queryLiveAfterDelete,false);}
  return receipt;
 }
}],['scripts/engine/check-r15-studio-gpu-timer-capability.ts','scripts/engine/reference-machine.ts',
 'docs/design/R15-RENDER-ANIMATION-CONTRACT.json'],()=>files);
