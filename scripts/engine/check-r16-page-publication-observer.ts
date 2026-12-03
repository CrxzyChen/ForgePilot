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
const base = resolve('artifacts/engine-functional/r16-page-publication-observer'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), inputs = new Set<string>([process.argv[1]!, capturePath, packetFile, 'docs/testing/R16-PAGE-PUBLICATION-OBSERVER.json']);
const originalPath = 'studio/electron/preload.ts', original = readFileSync(originalPath, 'utf8');
const relayPath='studio/electron/full-state-relay.ts', relayOriginal=readFileSync(relayPath,'utf8');
inputs.add(relayPath);
const candidate=relayOriginal; const sourceManifest={edits:[]};
const identityBefore='  let active = true, port: MessagePort | undefined, serial = 0;';
const identityAfter=identityBefore+'\n  (window as any).relayCallbackIsOriginal=callback===(window as any).originalCallback;';
assert.equal(relayOriginal.split(identityBefore).length,2);
const sources={bridge:relayOriginal.replace(identityBefore,identityAfter),relay:candidate.replace(identityBefore,identityAfter)};
writeFileSync(join(out,'relay-original.ts'),relayOriginal);writeFileSync(join(out,'relay-candidate.ts'),candidate);
const completion = `\ncontextBridge.exposeInMainWorld('diag',{complete:r=>ipcRenderer.send('relay-complete',r),cancelled:()=>ipcRenderer.send('relay-cancelled')});\n`;
const preloads: Record<string, string> = {};
for (const mode of ['bridge', 'relay']) {
  const source = original + completion;
  const sourceFile = join(out, mode + '-preload.ts'), bundle = join(out, mode + '-preload.cjs'); writeFileSync(sourceFile, source);
  const result = await build({ stdin: { contents: source, resolveDir: resolve('studio/electron'), sourcefile: resolve(originalPath), loader: 'ts' }, outfile: bundle, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], plugins:[{name:'isolated-payload-reuse',setup(build){build.onLoad({filter:/[\\/]full-state-relay[.]ts$/},()=>({contents:sources[mode as 'bridge'|'relay'],loader:'ts',resolveDir:resolve('studio/electron')}));}}], metafile: true, sourcemap: true, logLevel: 'silent' });
  for (const path of Object.keys(result.metafile.inputs)) if (!path.startsWith('<stdin>') && path !== resolve(originalPath)) inputs.add(path);
  preloads[mode] = bundle;
}
inputs.add(originalPath);
writeFileSync(join(out, 'specialization.json'), JSON.stringify({ original: originalPath, originalSha256: hashFile(originalPath), relayPath, relaySha256:hashFile(relayPath), candidate:join(out,'relay-candidate.ts'), edits:sourceManifest.edits, identityBefore, identityAfter, completion, modes:{bridge:'CURRENT_FULL_NATIVE_RELAY',relay:'EXISTING_PAGE_FULL_PUBLICATION_DECODER'}, productChange: false }, null, 2));
const oracle = join(out, 'oracle.cjs');
const built = await build({ entryPoints: ['studio/workspace/native-runtime-publication.ts'], outfile: oracle, bundle: true, platform: 'node', format: 'cjs', metafile: true, logLevel: 'silent' });
for (const path of Object.keys(built.metafile.inputs)) inputs.add(path);
const observerPath='studio/workspace/runtime-publication-subscription.ts';
const observerOriginal=readFileSync(observerPath,'utf8');
const observerBefore='  let previous: RuntimeSessionSummary | undefined;';
const observerAfter=observerBefore+'\n  (window as any).relayCallbackIsOriginal=publish===(window as any).originalCallback;';
assert.equal(observerOriginal.split(observerBefore).length,2);
const observerSource=observerOriginal.replace(observerBefore,observerAfter);
writeFileSync(join(out,'observer-source.ts'),observerSource);
const observerBuild=await build({stdin:{contents:observerSource,resolveDir:resolve('studio/workspace'),sourcefile:resolve(observerPath),loader:'ts'},outfile:join(out,'observer.js'),bundle:true,platform:'browser',format:'iife',globalName:'R16Observer',metafile:true,logLevel:'silent'});
inputs.add(observerPath);for(const p of Object.keys(observerBuild.metafile.inputs))if(!p.startsWith('<stdin>'))inputs.add(p);
writeFileSync(join(out,'observer-specialization.json'),JSON.stringify({original:observerPath,sha256:hashFile(observerPath),observerBefore,observerAfter,productChange:false},null,2));
const renderer = join(out, 'renderer.js'), page = join(out, 'index.html'), main = join(out, 'main.cjs');
writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>Full legacy callback diagnostic</title><script src="observer.js"></script><script src="renderer.js"></script>');
writeFileSync(renderer, `let batch=0,count=0,total=0,states=[];window.callbackCount=0;
window.originalCallback=state=>{count++;total++;window.callbackCount++;if(batch===0)states.push(state);if(count===128){window.diag.complete({batch,count,total,last:{status:state.status,tick:state.tick,sequence:state.sequence},states:batch===0?states:undefined,relayIdentity:window.relayCallbackIsOriginal});states=[];count=0;batch++;}};
const api=window.aiGameStudio.workspace;
window.stopProbe=new URLSearchParams(location.search).get('mode')==='relay'
 ?R16Observer.subscribeRuntimePublications(fn=>api.onRuntimePublication(fn),async()=>{const result=await api.refreshRuntimePublication();if(!result.ok)throw Error('Runtime publication refresh failed');},window.originalCallback)
 :api.onRuntimeState(window.originalCallback);
window.cancelProbe=()=>{window.stopProbe();window.diag.cancelled();};`);
writeFileSync(main, `const {app,BrowserWindow,ipcMain}=require('electron');const assert=require('node:assert/strict');const{readFileSync,writeFileSync,mkdirSync}=require('node:fs');const{deserialize}=require('node:v8');const{pathToFileURL}=require('node:url');
const{applyRuntimePublication,createRuntimeRenderPayloadOwner}=require(${JSON.stringify(oracle)});
const mode=process.argv[2],out=process.argv[3],page=${JSON.stringify(page)},preloads=${JSON.stringify(preloads)};
const packets=JSON.parse(readFileSync(${JSON.stringify(packetFile)},'utf8')).map(p=>deserialize(Buffer.from(p,'base64')));assert.equal(packets.length,128);assert(['bridge','relay'].includes(mode));mkdirSync(out,{recursive:true});app.setPath('userData',out+'/user-data');
let previous;const own=createRuntimeRenderPayloadOwner();const expected=packets.map(p=>{let next=applyRuntimePublication(previous,structuredClone(p));if(next.renderSnapshot){const payload=own(next.renderSnapshot.payload);if(payload!==next.renderSnapshot.payload)next={...next,renderSnapshot:{...next.renderSnapshot,payload}};}previous=next;return next;});
let win,batch=-1,refreshes=0,started,measuredMs,profile,beforeHeap,afterHeap,cancelCount;const acknowledgments=[];
let yes,no;const done=new Promise((resolve,reject)=>{yes=resolve;no=reject;});const trusted=e=>assert(win&&e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame&&e.senderFrame.url===pathToFileURL(page).href+'?mode='+mode);
function next(){batch++;for(const delivery of packets)win.webContents.send('studio:workspace:runtime-state',delivery);}
ipcMain.handle('studio:workspace:runtime-refresh',e=>{try{trusted(e);refreshes++;assert.equal(refreshes,1);next();return {ok:true,value:undefined};}catch(error){no(error);return {ok:false,error:{code:'DIAGNOSTIC_REFRESH',message:String(error)}};}});
ipcMain.on('relay-complete',(e,r)=>{void(async()=>{trusted(e);assert.equal(r.batch,batch);assert.equal(r.count,128);assert.equal(r.total,(batch+1)*128);assert.deepEqual(r.last,{status:expected.at(-1).status,tick:expected.at(-1).tick,sequence:expected.at(-1).sequence});if(mode==='relay')assert.equal(r.relayIdentity,true);
 if(batch===0){assert.deepEqual(r.states,expected);beforeHeap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');await win.webContents.debugger.sendCommand('HeapProfiler.startSampling',{samplingInterval:32768,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});started=performance.now();next();return;}
 acknowledgments.push({batch,count:r.count,last:r.last});if(batch<30){next();return;}
 measuredMs=performance.now()-started;profile=await win.webContents.debugger.sendCommand('HeapProfiler.stopSampling');afterHeap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');await win.webContents.executeJavaScript('window.cancelProbe()');
 })().catch(no);});
ipcMain.on('relay-cancelled',e=>{void(async()=>{trusted(e);cancelCount=await win.webContents.executeJavaScript('window.callbackCount');assert.equal(cancelCount,31*128);for(const p of packets)win.webContents.send('studio:workspace:runtime-state',p);await new Promise(r=>setTimeout(r,200));assert.equal(await win.webContents.executeJavaScript('window.callbackCount'),cancelCount);yes();})().catch(no);});
app.whenReady().then(async()=>{let failure;try{win=new BrowserWindow({show:false,webPreferences:{preload:preloads[mode],sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.debugger.attach('1.3');const timer=setTimeout(()=>no(Error('RELAY_TIMEOUT')),60000);try{await win.loadFile(page,{query:{mode}});await done;}finally{clearTimeout(timer);}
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
await runEngineGate('R16', 'r16-page-publication-observer/1', 'page-publication-observer', 'ISOLATED_PAGE_FULL_DECODER_READONLY_OBSERVATION_NOT_PRODUCT_OR_RSS', cases,
  [...inputs], () => readdirSync(out, { recursive: true, withFileTypes: true }).filter(p => p.isFile() && !p.parentPath.includes('user-data')).map(p => join(p.parentPath, p.name)));
