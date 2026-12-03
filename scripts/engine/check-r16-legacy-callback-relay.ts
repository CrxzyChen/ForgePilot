import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';

const capturePath = 'artifacts/engine-functional/R16/runtime-port-stream/run-wlFMxt/result.json';
const capture = JSON.parse(readFileSync(capturePath, 'utf8'));
assert.equal(capture.status, 'PASS'); assert.deepEqual(capture.changedInputs, []);
const packetFile = capture.cases[0].details.packetFile as string;
assert.equal(hashFile(packetFile), capture.artifactHashes[packetFile]);
const base = resolve('artifacts/engine-functional/r16-legacy-callback-relay'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), inputs = new Set<string>([process.argv[1]!, capturePath, packetFile, 'docs/testing/R16-LEGACY-CALLBACK-RELAY-DIAGNOSTIC.json']);
const originalPath = 'studio/electron/preload.ts', original = readFileSync(originalPath, 'utf8');
const start = original.indexOf('    onRuntimeState: ('), end = original.indexOf('    onRuntimePublication:', start);
assert(start >= 0 && end > start);
const oldMethod = original.slice(start, end);
assert(oldMethod.includes(') =>\n      subscribeRuntimePublications('));
const relaySource = `
function fullStateRelay(callback) {
 const id=crypto.randomUUID(),channel=new MessageChannel();let active=true;
 const disposeMain=contextBridge.executeInMainWorld({func:(id,callback)=>{
  let port,active=true;
  window.relayCallbackIsOriginal=callback===window.originalCallback;
  const handoff=event=>{if(event.source!==window||event.data?.id!==id||event.data?.kind!=='full-state-relay'||event.ports.length!==1)return;
   window.removeEventListener('message',handoff);port=event.ports[0];if(!active){port.close();return;}
   port.onmessage=event=>{if(active)callback(event.data);};port.start();};
  window.addEventListener('message',handoff);
  return ()=>{active=false;window.removeEventListener('message',handoff);if(port){port.onmessage=null;port.close();port=undefined;}};
 },args:[id,callback]});
 window.postMessage({kind:'full-state-relay',id},'*',[channel.port2]);
 return {publish:value=>{if(active)channel.port1.postMessage(value);},dispose:()=>{if(active){active=false;channel.port1.close();disposeMain();}}};
}
`;
const method = oldMethod.replace(') =>\n      subscribeRuntimePublications(', ') => {\n      const relay=fullStateRelay(listener);\n      const unsubscribe=subscribeRuntimePublications(')
  .replace('        listener,\n      ),', '        relay.publish,\n      );\n      return ()=>{unsubscribe();relay.dispose();};\n    },');
assert.notEqual(method, oldMethod); assert(method.includes('relay.publish'));
const completion = `\ncontextBridge.exposeInMainWorld('diag',{complete:r=>ipcRenderer.send('relay-complete',r),cancelled:()=>ipcRenderer.send('relay-cancelled')});\n`;
const preloads: Record<string, string> = {};
for (const mode of ['bridge', 'relay']) {
  const source = mode === 'bridge' ? original + completion : original.slice(0, start) + method + original.slice(end) + relaySource + completion;
  const sourceFile = join(out, mode + '-preload.ts'), bundle = join(out, mode + '-preload.cjs'); writeFileSync(sourceFile, source);
  const result = await build({ stdin: { contents: source, resolveDir: resolve('studio/electron'), sourcefile: resolve(originalPath), loader: 'ts' }, outfile: bundle, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], metafile: true, sourcemap: true, logLevel: 'silent' });
  for (const path of Object.keys(result.metafile.inputs)) if (!path.startsWith('<stdin>') && path !== resolve(originalPath)) inputs.add(path);
  preloads[mode] = bundle;
}
inputs.add(originalPath);
writeFileSync(join(out, 'specialization.json'), JSON.stringify({ original: originalPath, originalSha256: hashFile(originalPath), oldMethod, method, relaySource, completion, productChange: false }, null, 2));
const oracle = join(out, 'oracle.cjs');
const built = await build({ entryPoints: ['studio/workspace/native-runtime-publication.ts'], outfile: oracle, bundle: true, platform: 'node', format: 'cjs', metafile: true, logLevel: 'silent' });
for (const path of Object.keys(built.metafile.inputs)) inputs.add(path);
const renderer = join(out, 'renderer.js'), page = join(out, 'index.html'), main = join(out, 'main.cjs');
writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>Full legacy callback diagnostic</title><script src="renderer.js"></script>');
writeFileSync(renderer, `let batch=0,count=0,total=0,states=[];window.callbackCount=0;
window.originalCallback=state=>{count++;total++;window.callbackCount++;if(batch===0)states.push(state);if(count===128){window.diag.complete({batch,count,total,last:{status:state.status,tick:state.tick,sequence:state.sequence},states:batch===0?states:undefined,relayIdentity:window.relayCallbackIsOriginal});states=[];count=0;batch++;}};
window.stopProbe=window.aiGameStudio.workspace.onRuntimeState(window.originalCallback);
window.cancelProbe=()=>{window.stopProbe();window.diag.cancelled();};`);
writeFileSync(main, `const {app,BrowserWindow,ipcMain}=require('electron');const assert=require('node:assert/strict');const{readFileSync,writeFileSync,mkdirSync}=require('node:fs');const{deserialize}=require('node:v8');const{pathToFileURL}=require('node:url');
const{applyRuntimePublication,createRuntimeRenderPayloadOwner}=require(${JSON.stringify(oracle)});
const mode=process.argv[2],out=process.argv[3],page=${JSON.stringify(page)},preloads=${JSON.stringify(preloads)};
const packets=JSON.parse(readFileSync(${JSON.stringify(packetFile)},'utf8')).map(p=>deserialize(Buffer.from(p,'base64')));assert.equal(packets.length,128);assert(['bridge','relay'].includes(mode));mkdirSync(out,{recursive:true});app.setPath('userData',out+'/user-data');
let previous;const own=createRuntimeRenderPayloadOwner();const expected=packets.map(p=>{let next=applyRuntimePublication(previous,structuredClone(p));if(next.renderSnapshot){const payload=own(next.renderSnapshot.payload);if(payload!==next.renderSnapshot.payload)next={...next,renderSnapshot:{...next.renderSnapshot,payload}};}previous=next;return next;});
let win,batch=-1,refreshes=0,started,measuredMs,profile,beforeHeap,afterHeap,cancelCount;const acknowledgments=[];
let yes,no;const done=new Promise((resolve,reject)=>{yes=resolve;no=reject;});const trusted=e=>assert(win&&e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame&&e.senderFrame.url===pathToFileURL(page).href);
function next(){batch++;for(const delivery of packets)win.webContents.send('studio:workspace:runtime-state',delivery);}
ipcMain.handle('studio:workspace:runtime-refresh',e=>{try{trusted(e);refreshes++;assert.equal(refreshes,1);next();return {ok:true,value:undefined};}catch(error){no(error);return {ok:false,error:{code:'DIAGNOSTIC_REFRESH',message:String(error)}};}});
ipcMain.on('relay-complete',(e,r)=>{void(async()=>{trusted(e);assert.equal(r.batch,batch);assert.equal(r.count,128);assert.equal(r.total,(batch+1)*128);assert.deepEqual(r.last,{status:expected.at(-1).status,tick:expected.at(-1).tick,sequence:expected.at(-1).sequence});if(mode==='relay')assert.equal(r.relayIdentity,true);
 if(batch===0){assert.deepEqual(r.states,expected);beforeHeap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');await win.webContents.debugger.sendCommand('HeapProfiler.startSampling',{samplingInterval:32768,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});started=performance.now();next();return;}
 acknowledgments.push({batch,count:r.count,last:r.last});if(batch<30){next();return;}
 measuredMs=performance.now()-started;profile=await win.webContents.debugger.sendCommand('HeapProfiler.stopSampling');afterHeap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');await win.webContents.executeJavaScript('window.cancelProbe()');
 })().catch(no);});
ipcMain.on('relay-cancelled',e=>{void(async()=>{trusted(e);cancelCount=await win.webContents.executeJavaScript('window.callbackCount');assert.equal(cancelCount,31*128);for(const p of packets)win.webContents.send('studio:workspace:runtime-state',p);await new Promise(r=>setTimeout(r,200));assert.equal(await win.webContents.executeJavaScript('window.callbackCount'),cancelCount);yes();})().catch(no);});
app.whenReady().then(async()=>{let failure;try{win=new BrowserWindow({show:false,webPreferences:{preload:preloads[mode],sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.debugger.attach('1.3');const timer=setTimeout(()=>no(Error('RELAY_TIMEOUT')),60000);try{await win.loadFile(page);await done;}finally{clearTimeout(timer);}
 writeFileSync(out+'/allocation.json',JSON.stringify(profile));let estimatedBytes=0,nodes=0;const visit=n=>{nodes++;estimatedBytes+=n.selfSize;for(const c of n.children)visit(c);};visit(profile.profile.head);
 const result={status:'PASS',mode,parent:{pid:process.pid,creationTime:app.getAppMetrics().find(p=>p.pid===process.pid).creationTime},versions:process.versions,refreshes,warmDeepValueComparisons:128,messages:3840,batches:30,maximumOutstandingPackets:128,acknowledgments,cancelCount,cancelledExtraPackets:128,relayCallbackIdentity:mode==='relay',estimatedBytes,nodes,samples:profile.profile.samples.length,measuredMs,beforeHeap,afterHeap,packetCoverage:{running:expected.filter(p=>p.status==='running').length,maximumTick:Math.max(...expected.map(p=>p.tick)),maximumAudioVoices:Math.max(...expected.map(p=>p.nativeAudioSnapshot?.payload?.voices?.length??0)),renderKinds:packets.reduce((a,p)=>{a[p.render.kind]=(a[p.render.kind]??0)+1;return a;},{})},qualification:'NOT_RUN'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));
 }catch(error){failure=String(error.stack??error);writeFileSync(out+'/result.json',JSON.stringify({status:'FAIL',mode,failure,batch,refreshes,acknowledgments},null,2));}finally{win?.destroy();app.exit(failure?1:0);}});`);
const electron = createRequire(import.meta.url)('electron') as string; inputs.add(electron);
const cases = [];
for (let repetition = 1; repetition <= 3; repetition++) for (const mode of repetition % 2 ? ['bridge', 'relay'] : ['relay', 'bridge']) {
  cases.push({ id: `${mode}-${repetition}-full-values-and-cancellation`, async run() {
    const arm = join(out, mode + '-' + repetition); mkdirSync(arm);
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main, mode, arm], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 90000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(arm, 'process.json'), JSON.stringify({ exit, pid: child.pid, stdout, stderr }, null, 2));
    const result = JSON.parse(readFileSync(join(arm, 'result.json'), 'utf8')); assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS'); assert.equal(result.acknowledgments.length, 30);
    return { receipt: join(arm, 'result.json'), profile: join(arm, 'allocation.json'), ...result };
  } });
}
await runEngineGate('R16', 'r16-legacy-callback-relay-diagnostic/1', 'legacy-callback-relay', 'ISOLATED_FULL_STATE_CALLBACK_RELAY_NOT_PRODUCT_OR_RSS', cases,
  [...inputs], () => readdirSync(out, { recursive: true, withFileTypes: true }).filter(p => p.isFile() && !p.parentPath.includes('user-data')).map(p => join(p.parentPath, p.name)));
