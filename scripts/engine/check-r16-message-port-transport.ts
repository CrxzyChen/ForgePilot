import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';

const capturePath = process.argv[2]!; assert(capturePath);
const capture = JSON.parse(readFileSync(capturePath, 'utf8'));
assert.equal(capture.status, 'PASS'); assert.deepEqual(capture.changedInputs, []); assert.deepEqual(capture.skips, []);
for (const [path, hash] of Object.entries({ ...capture.hashes, ...capture.artifactHashes })) assert.equal(hashFile(path), hash, path);
const packetFile = capture.cases[0].details.packetFile as string;
const base = resolve('artifacts/engine-functional/r16-message-port-transport'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const preload = join(out, 'preload.cjs'), renderer = join(out, 'renderer.js'), main = join(out, 'main.cjs'), page = join(out, 'index.html'), oracle = join(out, 'oracle.cjs');
const receiverSource = `import {applyRuntimePublication,createRuntimeRenderPayloadOwner} from './studio/workspace/native-runtime-publication.ts';
let previous,own,count=0,batch=-1,states=[],last;
function receive(message){try{
 if(message.kind==='begin'){if(message.batch!==batch+1)throw Error('BATCH_ORDER');batch=message.batch;count=0;previous=undefined;own=createRuntimeRenderPayloadOwner();states=[];return;}
 if(message.kind==='end'){if(count!==128)throw Error('PACKET_COUNT');window.probe.complete({batch,count,last,states:batch===0?states:undefined});return;}
 if(message.kind!=='packet'||message.batch!==batch||message.index!==count)throw Error('PACKET_ORDER');
 let next=applyRuntimePublication(previous,message.delivery);const snapshot=next.renderSnapshot;
 if(snapshot){const payload=own(snapshot.payload);if(payload!==snapshot.payload)next={...next,renderSnapshot:{...snapshot,payload}};}
 previous=next;last={status:next.status,tick:next.tick,sequence:next.sequence};if(batch===0)states.push(next);count++;
 }catch(e){window.probe.complete({error:String(e.stack??e),batch,count});}}
window.probe.listen(receive);
window.addEventListener('message',e=>{if(e.source!==window||e.data!=='r16-diagnostic-runtime-port'||e.ports.length!==1)return;const port=e.ports[0];port.onmessage=e=>receive(e.data);port.start();window.probe.ready();});
window.probe.loaded();`;
const rendererBuild = await build({ stdin: { contents: receiverSource, resolveDir: process.cwd(), sourcefile: 'r16-message-port-receiver.ts', loader: 'ts' }, outfile: renderer, bundle: true, platform: 'browser', format: 'iife', metafile: true, sourcemap: true, logLevel: 'silent' });
await build({ entryPoints: ['studio/workspace/native-runtime-publication.ts'], outfile: oracle, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>Runtime transport diagnostic</title><script src="renderer.js"></script>');
writeFileSync(preload, `const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('probe',{
 listen:fn=>ipcRenderer.on('r16-packet',(_event,message)=>fn(message)),
 loaded:()=>ipcRenderer.send('r16-loaded'),ready:()=>ipcRenderer.send('r16-ready'),complete:result=>ipcRenderer.send('r16-complete',result)
});
ipcRenderer.on('r16-port',event=>window.postMessage('r16-diagnostic-runtime-port','*',event.ports));`);
writeFileSync(main, `const {app,BrowserWindow,ipcMain,MessageChannelMain}=require('electron');
const assert=require('node:assert/strict');const {readFileSync,writeFileSync,mkdirSync}=require('node:fs');const{deserialize}=require('node:v8');
const {pathToFileURL}=require('node:url');const{applyRuntimePublication,createRuntimeRenderPayloadOwner}=require(${JSON.stringify(oracle)});
const mode=process.argv[2],out=process.argv[3],page=${JSON.stringify(page)},packets=JSON.parse(readFileSync(${JSON.stringify(packetFile)},'utf8')).map(p=>deserialize(Buffer.from(p,'base64')));
assert(['bridge','port'].includes(mode));assert.equal(packets.length,128);mkdirSync(out,{recursive:true});app.setPath('userData',out+'/user-data');
let previous;const own=createRuntimeRenderPayloadOwner();const expected=packets.map(p=>{let next=applyRuntimePublication(previous,structuredClone(p));if(next.renderSnapshot){const payload=own(next.renderSnapshot.payload);if(payload!==next.renderSnapshot.payload)next={...next,renderSnapshot:{...next.renderSnapshot,payload}};}previous=next;return next;});
let win,port,batch=-1,started,profile,beforeHeap,afterHeap,measuredMs;const acknowledgments=[];let resolveDone,rejectDone;const done=new Promise((yes,no)=>{resolveDone=yes;rejectDone=no});
const trusted=e=>assert(win&&e.sender===win.webContents&&e.senderFrame.url===pathToFileURL(page).href);
const send=message=>mode==='port'?port.postMessage(message):win.webContents.send('r16-packet',message);
function next(){batch++;send({kind:'begin',batch});for(let index=0;index<128;index++)send({kind:'packet',batch,index,delivery:packets[index]});send({kind:'end',batch});}
ipcMain.on('r16-loaded',e=>{try{trusted(e);if(mode==='bridge')next();else{const channel=new MessageChannelMain();port=channel.port1;port.start();win.webContents.postMessage('r16-port',null,[channel.port2]);}}catch(e){rejectDone(e);}});
ipcMain.on('r16-ready',e=>{try{trusted(e);assert.equal(mode,'port');assert.equal(batch,-1);next();}catch(e){rejectDone(e);}});
ipcMain.on('r16-complete',(e,r)=>{void(async()=>{trusted(e);assert(!r.error,r.error);assert.equal(r.batch,batch);assert.equal(r.count,128);
 const last=expected.at(-1);assert.deepEqual(r.last,{status:last.status,tick:last.tick,sequence:last.sequence});
 if(batch===0){assert.deepEqual(r.states,expected);beforeHeap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');await win.webContents.debugger.sendCommand('HeapProfiler.startSampling',{samplingInterval:32768,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});started=performance.now();next();return;}
 acknowledgments.push({batch,count:r.count,last:r.last});
 if(batch<30){next();return;}
 measuredMs=performance.now()-started;profile=await win.webContents.debugger.sendCommand('HeapProfiler.stopSampling');afterHeap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');resolveDone();
 })().catch(rejectDone);});
app.whenReady().then(async()=>{let failure;try{win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true,nodeIntegration:false,sandbox:true}});win.webContents.debugger.attach('1.3');
 const timer=setTimeout(()=>rejectDone(Error('TRANSPORT_TIMEOUT')),60000);try{await win.loadFile(page);await done;}finally{clearTimeout(timer);}
 writeFileSync(out+'/allocation.json',JSON.stringify(profile));let estimatedBytes=0,nodes=0;const visit=n=>{nodes++;estimatedBytes+=n.selfSize;for(const c of n.children)visit(c);};visit(profile.profile.head);
 const result={status:'PASS',mode,parent:{pid:process.pid,creationTime:app.getAppMetrics().find(p=>p.pid===process.pid).creationTime},packetCoverage:{running:expected.filter(p=>p.status==='running').length,maximumTick:Math.max(...expected.map(p=>p.tick)),maximumAudioVoices:Math.max(...expected.map(p=>p.nativeAudioSnapshot?.payload?.voices?.length??0)),renderKinds:packets.reduce((m,p)=>{m[p.render.kind]=(m[p.render.kind]??0)+1;return m;},{})},versions:process.versions,warmDeepValueComparisons:128,batches:30,messages:3840,maximumOutstandingPackets:128,acknowledgments,measuredMs,estimatedBytes,samples:profile.profile.samples.length,nodes,beforeHeap,afterHeap,qualification:'NOT_RUN'};
 writeFileSync(out+'/result.json',JSON.stringify(result,null,2));
 }catch(e){failure=String(e.stack??e);writeFileSync(out+'/result.json',JSON.stringify({status:'FAIL',mode,failure,batch,acknowledgments,versions:process.versions},null,2));}
 finally{port?.close();win?.destroy();app.exit(failure?1:0);}});`);
const electron = createRequire(import.meta.url)('electron') as string;
const cases = [];
for (let repetition = 1; repetition <= 3; repetition++) for (const mode of repetition % 2 ? ['bridge', 'port'] : ['port', 'bridge']) {
  cases.push({ id: `${mode}-independent-parent-${repetition}-128exact-values-3840ordered-deliveries`, async run() {
    const arm = join(out, `${mode}-${repetition}`); mkdirSync(arm);
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main, mode, arm], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 90000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(arm, 'process.json'), JSON.stringify({ exit, pid:child.pid, stdout, stderr }, null, 2));
    const result = JSON.parse(readFileSync(join(arm, 'result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS'); assert.equal(result.acknowledgments.length, 30);
    return { receipt: join(arm, 'result.json'), profile: join(arm, 'allocation.json'), ...result };
  } });
}
await runEngineGate('R16', 'r16-message-port-transport-diagnostic/1', 'message-port-transport', 'ISOLATED_ORDERED_TRANSPORT_ALLOCATION_NOT_PRODUCT_OR_RSS', cases,
  [process.argv[1]!, capturePath, packetFile, ...Object.keys(capture.hashes), ...Object.keys(capture.artifactHashes), ...Object.keys(rendererBuild.metafile.inputs).filter(p => !p.endsWith('r16-message-port-receiver.ts')), 'docs/testing/R16-MESSAGE-PORT-TRANSPORT-DIAGNOSTIC.json', electron],
  () => readdirSync(out, { recursive: true, withFileTypes: true }).filter(p => p.isFile() && !p.parentPath.includes('user-data')).map(p => join(p.parentPath, p.name)));
