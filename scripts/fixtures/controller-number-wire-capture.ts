import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {join,resolve} from 'node:path';
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import electron from 'electron';

/** Isolated actual main -> IPC -> contextBridge -> renderer admission experiment.
 * No default Studio path is replaced. Timing includes all encode/decode work and
 * conservative observer/acknowledgement overhead, with the same complete packet. */
export async function captureControllerNumberWire(output:string,frame:string,files:string[]) {
 const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
 const source=(path:string)=>JSON.stringify(resolve(path).replaceAll('\\','/'));
 const preload=save('preload.cjs',`const{contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('wireFixture',{listen:f=>ipcRenderer.on('packet',(_e,p)=>f(p)),ack:p=>ipcRenderer.send('ack',p),ready:()=>ipcRenderer.send('ready')});`);
 const renderer=save('renderer.ts',`import{ownNativeControllerRender}from${source('studio/resource-validation/native-controller-render.ts')};
import{unpackNativeControllerRender}from${source('studio/presentation/native-controller-wire.ts')};
let expected,accepted;
function bits(a,b){if(typeof a==='number'){if(!Object.is(a,b))throw Error('NUMBER_CHANGED');return 1}if(a&&typeof a==='object'){if(!b||typeof b!=='object'||Object.keys(a).join('|')!==Object.keys(b).join('|'))throw Error('FIELDS_CHANGED');let n=0;for(const k of Object.keys(a))n+=bits(a[k],b[k]);return n}if(a!==b)throw Error('VALUE_CHANGED');return 0}
window.wireFixture.listen(({index,route,packet})=>{try{
 const start=performance.now();const decoded=route==='packed'?unpackNativeControllerRender(packet):ownNativeControllerRender(packet);const decodeMs=performance.now()-start;
 if(!expected)expected=decoded;const numericFields=bits(expected,decoded);accepted=decoded;
 const isArrayBuffer=route==='packed'?packet.values instanceof ArrayBuffer:null;
 if(route==='packed'){if(!isArrayBuffer)throw Error('BUFFER_NOT_PRESERVED');new DataView(packet.values).setFloat64(0,NaN,true);bits(expected,accepted)}
 window.wireFixture.ack({index,route,decodeMs,numericFields,isArrayBuffer,actors:decoded.observation.actors.length});
}catch(error){window.wireFixture.ack({index,route,error:String(error),stack:error.stack})}});
window.wireFixture.ready();`);
 await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',format:'esm',minify:true,logLevel:'silent'});files.push(join(output,'renderer.js'));
 const html=save('index.html','<div>Controller transport experiment</div><script type="module"src="renderer.js"></script>');
 const main=save('main.ts',`import{app,BrowserWindow,ipcMain}from'electron';import{readFileSync,writeFileSync}from'node:fs';
import{ownNativeControllerRender}from${source('studio/resource-validation/native-controller-render.ts')};
import{packNativeControllerRender}from${source('studio/presentation/native-controller-wire.ts')};
app.setPath('userData',${JSON.stringify(join(output,'user-data'))});
app.whenReady().then(async()=>{let w;const rows=[];try{
 const raw=JSON.parse(readFileSync(${JSON.stringify(resolve(frame))},'utf8')).payload.controller,packet=ownNativeControllerRender(raw);
 let expectedIndex=-1,done,ready;const readyPromise=new Promise(r=>ready=r);
 ipcMain.on('ready',()=>ready());ipcMain.on('ack',(e,row)=>{if(e.sender!==w.webContents||row.index!==expectedIndex)throw Error('ACK_IDENTITY_CHANGED');done(row)});
 w=new BrowserWindow({show:false,width:480,height:320,focusable:false,skipTaskbar:true,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true,backgroundThrottling:false}});
 await w.loadFile(${JSON.stringify(html)});await readyPromise;
 for(let run=0;run<3;run++)for(let sample=0;sample<720;sample++)for(const route of(run%2?['packed','object']:['object','packed'])){
  const index=rows.length;expectedIndex=index;const ack=new Promise(r=>done=r),start=performance.now(),wire=route==='packed'?packNativeControllerRender(packet):packet,encodeMs=performance.now()-start;
  w.webContents.send('packet',{index,route,packet:wire});const sent=performance.now();let timer;let row;try{row=await Promise.race([ack,new Promise((_r,reject)=>timer=setTimeout(()=>reject(Error('ACK_TIMEOUT')),10000))])}finally{clearTimeout(timer)}
  if(row.error)throw Error(JSON.stringify(row));if(row.route!==route||row.actors!==32)throw Error('PACKET_IDENTITY_CHANGED');
  rows.push({...row,run,sample,warm:sample<120,encodeMs,sendMs:sent-start-encodeMs,totalMs:performance.now()-start,numericBytes:route==='packed'?wire.values.byteLength:null});
  // Main source buffer must remain finite after the renderer mutated its IPC copy.
  if(route==='packed'&&!Number.isFinite(new DataView(wire.values).getFloat64(0,true)))throw Error('IPC_BUFFER_ALIASED');
 }
 writeFileSync(${JSON.stringify(join(output,'transport.json'))},JSON.stringify({status:'PASS',rows,contextIsolation:true,actualContextBridge:true,sourceFull32Actors:true,fullValidatorBothRoutes:true,defaultWiring:false,versions:{electron:process.versions.electron,chrome:process.versions.chrome,node:process.versions.node}}));w.close();app.exit(0);
 }catch(error){writeFileSync(${JSON.stringify(join(output,'transport-failure.json'))},JSON.stringify({error:String(error),stack:error.stack,rows}));w?.close();app.exit(1)}});`);
 await build({entryPoints:[main],outfile:join(output,'main.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});files.push(join(output,'main.mjs'));
 const run=spawnSync(electron as unknown as string,[join(output,'main.mjs')],{encoding:'utf8',windowsHide:true,timeout:240000,maxBuffer:4*1024*1024});
 save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
 for(const name of ['transport.json','transport-failure.json'])if(existsSync(join(output,name)))files.push(join(output,name));
 const failure=join(output,'transport-failure.json');assert(!existsSync(failure),existsSync(failure)?readFileSync(failure,'utf8'):'');assert.equal(run.status,0,run.stderr);assert(!run.error);
 return join(output,'transport.json');
}
