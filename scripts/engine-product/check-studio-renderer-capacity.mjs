import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { readJson, runEngineGate } from '../engine/evidence.ts';

mkdirSync('artifacts/engine-product/N08', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N08/renderer-capacity-'));
const electron = resolve('node_modules/electron/dist/electron.exe'), policy = join(out, 'policy.mjs');
const deps = await build({ entryPoints: ['studio/electron/renderer-memory-policy.ts'], outfile: policy, bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true, logLevel: 'silent' });
const worker = join(out, 'worker.mjs');
writeFileSync(worker, `import {parentPort,resourceLimits} from 'node:worker_threads';import {getHeapSpaceStatistics,getHeapStatistics} from 'node:v8';
let max=0,check=0,live;for(let r=0;r<96;r++){live=Array.from({length:32768},(_,i)=>({a:i,b:r,c:'sample-'+i}));check+=live[32767].a;max=Math.max(max,getHeapSpaceStatistics().find(s=>s.space_name==='new_space').space_size);await new Promise(r=>setImmediate(r));}
parentPort.postMessage({maxNewSpaceBytes:max,resourceLimits,check,heapLimit:getHeapStatistics().heap_size_limit});
`);
const probe = join(out, 'probe.mjs');
writeFileSync(probe, `import assert from 'node:assert/strict';import {app,BrowserWindow} from 'electron';import {Worker} from 'node:worker_threads';import {appendFileSync,writeFileSync} from 'node:fs';import {getHeapSpaceStatistics,getHeapStatistics} from 'node:v8';
import {applyStudioRendererMemoryPolicy,STUDIO_RENDERER_MEMORY_POLICY} from './policy.mjs';
const out=process.env.N08_PROBE_OUT,mode=process.env.N08_PROBE_MODE;app.setPath('userData',out+'/user-data');
app.commandLine.appendSwitch('disable-gpu-process-for-dx12-info-collection');
app.commandLine.appendSwitch('js-flags','--stack-trace-limit=12');
if(mode==='candidate')applyStudioRendererMemoryPolicy(app);
const flags=app.commandLine.getSwitchValue('js-flags');app.whenReady().then(async()=>{let win,result={mode,flags,versions:process.versions,policy:STUDIO_RENDERER_MEMORY_POLICY,forcedGc:false,qualification:'NOT_RUN'};
try{
 assert.throws(()=>applyStudioRendererMemoryPolicy(app),/AFTER_READY/);
 const worker=new Worker(new URL('./worker.mjs',import.meta.url),{resourceLimits:{maxYoungGenerationSizeMb:8,maxOldGenerationSizeMb:512,stackSizeMb:4}});
 result.worker=await new Promise((yes,no)=>{worker.once('message',yes);worker.once('error',no)});await new Promise(r=>worker.once('exit',r));
 let live,max=0,check=0;for(let r=0;r<96;r++){live=Array.from({length:32768},(_,i)=>({a:i,b:r,c:'sample-'+i}));check+=live[32767].a;max=Math.max(max,getHeapSpaceStatistics().find(s=>s.space_name==='new_space').space_size);await new Promise(r=>setImmediate(r));}
 result.main={maxNewSpaceBytes:max,check,heapLimit:getHeapStatistics().heap_size_limit};
 win=new BrowserWindow({show:false,width:640,height:480,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 await win.loadURL('data:text/html,<html><body>Studio renderer capacity probe</body></html>');win.webContents.debugger.attach('1.3');
 const command=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
 result.rendererWork=(await command('Runtime.evaluate',{expression:"(async()=>{let check=0,live;for(let r=0;r<96;r++){live=Array.from({length:32768},(_,i)=>({a:i,b:r,c:'sample-'+i}));check+=live[32767].a;await new Promise(r=>setTimeout(r,0));}return {check,last:live[32767]};})()",awaitPromise:true,returnByValue:true})).result.value;
 result.rendererPid=win.webContents.getOSProcessId();result.rendererHeap=await command('Runtime.getHeapUsage');
 await command('Tracing.start',{categories:'-*,disabled-by-default-memory-infra',transferMode:'ReturnAsStream',streamFormat:'json'});
 result.dump=await command('Tracing.requestMemoryDump',{deterministic:false,levelOfDetail:'detailed'});assert.equal(result.dump.success,true);
 let listener;const completed=new Promise((yes,no)=>{const t=setTimeout(()=>no(Error('TRACE_TIMEOUT')),15000);listener=(_e,m,p)=>{if(m==='Tracing.tracingComplete'){clearTimeout(t);yes(p);}};win.webContents.debugger.on('message',listener)});
 await command('Tracing.end');result.trace=await completed;assert(result.trace.stream&&!result.trace.dataLossOccurred);let bytes=0;writeFileSync(out+'/trace.json','');
 try{for(;;){const part=await command('IO.read',{handle:result.trace.stream,size:1048576}),data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=64*1024*1024);appendFileSync(out+'/trace.json',data);if(part.eof)break;}}finally{await command('IO.close',{handle:result.trace.stream});win.webContents.debugger.off('message',listener)}
 result.traceBytes=bytes;result.status='PASS';
}catch(e){result.status='FAIL';result.error=String(e.stack??e)}finally{writeFileSync(out+'/result.json',JSON.stringify(result,null,2));win?.destroy();app.exit(result.status==='PASS'?0:1)}});
`);
const arms = [], artifacts = [policy, worker, probe];
const files = directory => readdirSync(directory, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(directory,e.name)) : [join(directory,e.name)]);
await runEngineGate('N08', 'engine-studio-renderer-capacity/1', 'studio-renderer-capacity', 'INSTALLED_RUNTIME_MECHANISM_NOT_QUALIFICATION', [
  ...['default','candidate'].map(mode => ({ id: mode + '-installed-vm-capacity', async run() {
    const dir = join(out, mode); mkdirSync(dir);
    const env = { ...process.env, NODE_OPTIONS:'', NODE_PATH:'', N08_PROBE_OUT:dir, N08_PROBE_MODE:mode };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [probe], { windowsHide: true, stdio: ['ignore','pipe','pipe'], env });
    let stderr='',stdout='',forced=false; child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
    const timer = setTimeout(()=>{forced=true;child.kill()},60000);
    const exit=await new Promise(done=>child.once('close',(code,signal)=>done({code,signal})));clearTimeout(timer);
    writeFileSync(join(dir,'process.json'),JSON.stringify({...exit,forced,stderr,stdout},null,2));
    artifacts.push(join(dir,'process.json'),join(dir,'result.json'),join(dir,'trace.json'));
    assert.equal(forced,false);assert.equal(exit.code,0,stderr);assert.equal(exit.signal,null);
    const result=readJson(join(dir,'result.json')),trace=readJson(join(dir,'trace.json'));
    assert.equal(result.status,'PASS');assert.equal(result.forcedGc,false);assert.equal(result.rendererWork.check,96*32767);assert.equal(result.worker.check,96*32767);assert.equal(result.main.check,96*32767);
    assert.equal(result.flags,mode==='default'?'--stack-trace-limit=12':'--stack-trace-limit=12 --max-semi-space-size=4');
    const events=trace.traceEvents.filter(e=>e.args?.dumps?.allocators);assert.equal(new Set(events.map(e=>e.id)).size,1);
    const allocators=events.filter(e=>e.pid===result.rendererPid).flatMap(e=>Object.entries(e.args.dumps.allocators));
    const young=allocators.filter(([name])=>name==='v8/main/heap/new_space');assert.equal(young.length,1);
    const size=Number.parseInt(young[0][1].attrs.size.value,16);assert(size>0);
    if(mode==='candidate')assert(size<=8*1024*1024, 'Actual renderer nursery exceeds selected semi-space policy');
    assert.equal(result.worker.resourceLimits.maxYoungGenerationSizeMb,8);assert(result.worker.maxNewSpaceBytes>0);
    const row={mode,rendererNewSpaceBytes:size,worker:result.worker,workerObservedVsNominal:result.worker.maxNewSpaceBytes<=8*1024*1024?'WITHIN_NOMINAL_VALUE':'EXCEEDS_NOMINAL_VALUE_NOT_A_PHYSICAL_SPACE_CAP',main:result.main,versions:result.versions};arms.push(row);return row;
  } })),
  { id:'distribution-and-source-entry', run() {
    assert.equal(arms.length,2);assert(arms[0].rendererNewSpaceBytes>arms[1].rendererNewSpaceBytes);
    assert.equal(arms[0].worker.maxNewSpaceBytes,arms[1].worker.maxNewSpaceBytes);assert.equal(arms[0].worker.heapLimit,arms[1].worker.heapLimit);
    assert.equal(arms[0].main.maxNewSpaceBytes,arms[1].main.maxNewSpaceBytes);
    assert.equal(arms[0].main.heapLimit,arms[1].main.heapLimit);
    const source=readFileSync('studio/electron/main.ts','utf8');assert(source.includes("import { applyStudioRendererMemoryPolicy } from './renderer-memory-policy.ts';"));assert(source.indexOf('applyStudioRendererMemoryPolicy(app);')<source.indexOf('new BrowserWindow('));
    return {arms,ordinaryMainWired:true,scope:'One representative 8MiB worker and bounded allocation work, not every worker or full Workbench performance'};
  } },
], [process.argv[1], 'studio/electron/main.ts','docs/development/contracts/N08-STUDIO-RENDERER-CAPACITY.md','package-lock.json',...Object.keys(deps.metafile.inputs),...files(resolve('node_modules/electron/dist')),policy,worker,probe],()=>artifacts.filter(existsSync));
