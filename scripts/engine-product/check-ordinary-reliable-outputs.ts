import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from '../engine/audio2-public-fixture.ts';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-product/N02', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N02/ordinary-reliable-'));
const fixture = createAudio2PublicFixture(out, 'audio');
fixture.manifest.input_actions['fixture:input'] = 'number';
fixture.manifest.persistence = 'native-persistence-mailbox/2';
const put = (path: string, data: unknown) => writeFileSync(join(fixture.root, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
put('scripts/runtime.json', fixture.manifest);
put('input/actions.json', { version: 'input-actions/1', actions: [{ id: 'ui:activate', bindings: ['Enter'] }, { id: 'fixture:input', bindings: ['KeyG'] }] });
put('scripts/ui-audio.ts', `import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
 const s=ctx.getState()||{phase:0}; const input=ctx.readInput('fixture:input');
 if(s.phase===0&&input===1){ctx.controlAudio({voice:'voice:neutral-00',control:{op:'play',clip:'clip:tone-0',looping:false}});s.phase=1;}
 if(s.phase===1&&input===2){ctx.controlAudio({voice:'voice:neutral-00',control:{op:'stop'}});s.id=ctx.requestSave('proof');s.phase=2;}
 if(s.phase===2){const r=ctx.takePersistenceResult(s.id);if(r){if(r.outcome.status!=='saved')throw Error('SAVE_FAILED');if(ctx.takePersistenceResult(s.id)!==null)throw Error('DUPLICATE_SAVE_RECEIPT');s.phase=3;ctx.controlAudio({voice:'voice:neutral-00',control:{op:'play',clip:'clip:tone-0',looping:true}});}}
 ctx.setState(s);
}});`);
const files: string[] = [];
const write = (name: string, data: string) => { const path = join(out, name); writeFileSync(path, data); files.push(path); return path; };
const imp = (path: string) => JSON.stringify(resolve(path).replaceAll('\\', '/'));
const control = await build({ stdin: { contents: "export {StudioCommandRegistry} from './studio/workspace/studio-command-registry.ts';export {NativeSessionHost} from './studio/workspace/session-host-service.ts';export {readNativeAudioResource} from './studio/electron/native-audio-resource.ts';", resolveDir: process.cwd(), sourcefile: 'ordinary-reliable-control.ts' }, outfile: join(out, 'control/main.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true });
const worker = await build({ entryPoints: ['studio/workspace/runtime-session-worker.ts'], outfile: join(out, 'native-session-worker/worker.js'), bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true });
const renderer = write('renderer.tsx', `
import React from 'react';import {createRoot} from 'react-dom/client';
import {WorkbenchRuntimeEffects} from ${imp('studio/electron/renderer/WorkbenchRuntimeEffects.tsx')};
import {WorkbenchRuntimeView} from ${imp('studio/electron/renderer/WorkbenchRuntimeView.tsx')};
import {createWorkbenchRuntimeStore} from ${imp('studio/electron/renderer/workbench-runtime-store.ts')};
import {applyRuntimePublication} from ${imp('studio/workspace/native-runtime-publication.ts')};
import {nativeStudioAudio} from ${imp('studio/electron/renderer/native-studio-audio.ts')};
const errors=[],callbacks=new Map();let next=0,current,starts=0,publications=0;
const NativeContext=window.AudioContext;window.AudioContext=class extends NativeContext {createBufferSource(){const source=super.createBufferSource(),start=source.start.bind(source);source.start=(...args)=>{starts++;return start(...args)};return source;}};
window.aiGameStudio={workspace:{nativeAudioResource:(...args)=>window.test.resource(...args),assetPreview:async()=>({ok:false})}};
const store=createWorkbenchRuntimeStore({backend:'game-runtime',sessionId:null,generation:0,sequence:0,tick:0,seed:1,stateHash:null,durationMs:null,status:'stopped'}, {request:cb=>{callbacks.set(++next,cb);return next},cancel:id=>callbacks.delete(id)});
window.test.subscribe(frame=>{current=applyRuntimePublication(current,frame);publications++;store.publish(current)});
const root=createRoot(document.getElementById('root'));const error=message=>errors.push(message);
root.render(<><WorkbenchRuntimeEffects store={store} root={${JSON.stringify(fixture.root)}} buses={[]} assetPreviews={{}} setAssetPreviews={()=>{}} onError={error}/><WorkbenchRuntimeView store={store}>{r=><span>{r.tick}</span>}</WorkbenchRuntimeView></>);
window.gate={inspect:()=>({state:nativeStudioAudio.getSnapshot(),starts,errors,publications,tick:store.getSnapshot().tick,presentedTick:store.getPresentationSnapshot().tick,pendingFrames:callbacks.size}),unmount:()=>root.unmount()};
`);
const browser = await build({ entryPoints: [renderer], outfile: join(out, 'renderer.js'), bundle: true, platform: 'browser', format: 'esm', metafile: true, jsx: 'automatic' });
write('index.html', '<!doctype html><html><body><div id="root"></div><script type="module" src="renderer.js"></script></body></html>');
write('preload.cjs', "const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('test',{resource:(...args)=>ipcRenderer.invoke('resource',...args),subscribe:cb=>ipcRenderer.on('runtime-publication',(_e,value)=>cb(value))});");
const main = write('main.cjs', `
const {app,BrowserWindow,ipcMain,session}=require('electron'),assert=require('node:assert/strict'),{writeFileSync,readFileSync}=require('node:fs'),{join}=require('node:path');
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.whenReady().then(async()=>{
const {StudioCommandRegistry,NativeSessionHost,readNativeAudioResource}=await import('./control/main.mjs');
session.defaultSession.setPermissionRequestHandler((_w,_p,done)=>done(false));
const root=${JSON.stringify(fixture.root)};let release,resourceEntered=0,closed=false;const held=new Promise(r=>release=r);
ipcMain.handle('resource',async(_e,path,hash,project)=>{assert.equal(project,root);resourceEntered++;await held;return {ok:true,value:await readNativeAudioResource(root,path,hash,()=>!closed)}});
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:${imp('target/debug/kernelctl.exe')},worldRuntimePath:${imp('target/debug/game-runtime.exe')},playerExecutablePath:${imp('target/debug/ai-game-player.exe')},uiFontPath:${imp('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});
const w=new BrowserWindow({width:800,height:500,show:false,webPreferences:{preload:${JSON.stringify(join(out, 'preload.cjs'))},sandbox:true,contextIsolation:true,autoplayPolicy:'no-user-gesture-required'}});
const call=async(name,args={})=>(await registry.executeAsync(name,args)).data;
const js=code=>w.webContents.executeJavaScript(code);const inspect=()=>js('window.gate.inspect()');
const wait=async(fn,label)=>{const deadline=Date.now()+15000;while(Date.now()<deadline){if(await fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('TIMEOUT:'+label)};
const unsubscribe=registry.onRuntimePublication(frame=>w.webContents.send('runtime-publication',frame));
let result;const records=[];try{
 await w.loadFile(${JSON.stringify(join(out, 'index.html'))});await wait(()=>js('!!window.gate'),'renderer');
 await call('runtime.start',{continuous:true});await wait(async()=>(await inspect()).state.device?.status==='ready','device');
 registry.execute('runtime.input',{action:'fixture:input',value:1,source:'automation'});await wait(()=>resourceEntered>0,'resource read');
 registry.execute('runtime.input',{action:'fixture:input',value:2,source:'automation'});
 await wait(async()=>{const d=(await inspect()).state.delivery;return d.accepted===2&&d.rejected===1},'input/save consumed once and second semantic play');
 const heldState=await inspect();assert.equal(heldState.starts,0);assert.equal(heldState.state.delivery.pending,1);assert(heldState.tick>heldState.presentedTick);assert.equal(heldState.pendingFrames,1);assert.equal(heldState.errors.length,0);records.push({id:'ordinary-worker-input-save-audio-with-visual-frame-held',state:heldState});
 release();await wait(async()=>(await inspect()).state.delivery.started===1,'actual WebAudio start');
 const delivered=await inspect();assert.equal(delivered.starts,1);assert.equal(delivered.state.delivery.pending,0);assert.equal(delivered.state.delivery.acknowledged,2);assert.deepEqual(delivered.state.deliveryReceipts.map(r=>r.status),['rejected','device-started']);assert.equal(delivered.state.deliveryReceipts[1].playSequence,2);records.push({id:'short-intent-rejected-successor-device-started',state:delivered});
 await call('runtime.pause');const trace=await call('runtime.read_trace');const audit=trace.inputAudit;assert.equal(audit.accepted,2);assert.equal(audit.applied,2);assert.equal(audit.cancelled,0);assert.equal(audit.unconfirmed,0);assert.equal(audit.queued,0);assert.equal(audit.inFlight,0);assert.equal(audit.truncatedEvents,0);assert.deepEqual(audit.events.filter(r=>r.stage==='accepted').map(r=>r.value),[1,2]);assert.deepEqual(audit.events.filter(r=>r.stage==='applied').map(r=>r.sequence),[1,2]);records.push({id:'ordered-actual-committed-input-and-save-receipts',audit,persistence:trace.persistence});
 const envelope=JSON.parse(readFileSync(join(root,'.aigame/local/player-saves/proof.json'),'utf8'));const save=JSON.parse(envelope.payload),checkpoint=JSON.parse(save.checkpointJson);assert.equal(save.version,'native-persistent-save/2');assert.equal(checkpoint.state.systems['system:neutral-ui-audio'].phase,2);assert.equal(checkpoint.state.persistence.requests.length,1);assert.equal(checkpoint.state.persistence.requests[0].outcome.status,'saved');records[2].saved={tick:checkpoint.tick,request:checkpoint.state.persistence.requests[0],phase:2,successorPlaySequence:2,consumedOnceBySdk:true};
 await call('runtime.stop');await js('window.gate.unmount()');await wait(async()=>(await inspect()).state.phase==='inactive','retirement');const retired=await inspect();assert.equal(retired.errors.length,0);assert.equal(retired.state.delivery.pending,0);records.push({id:'ordinary-stop-owner-retired',state:retired});result={status:'PASS',records};
}catch(error){result={status:'FAIL',error:String(error),stack:error.stack,records,state:await inspect().catch(()=>null)}}
release();closed=true;unsubscribe();await call('runtime.stop').catch(()=>{});registry.dispose();await NativeSessionHost.shutdownIdleWorkers();writeFileSync(${JSON.stringify(join(out, 'probe.json'))},JSON.stringify({...result,electron:process.versions.electron},null,2));w.destroy();app.exit(result.status==='PASS'?0:1);
}).catch(error=>{writeFileSync(${JSON.stringify(join(out, 'probe.json'))},JSON.stringify({status:'FAIL',records:[],error:String(error),stack:error.stack},null,2));app.exit(1)});
`);
const sources = [...new Set([import.meta.filename, 'scripts/engine/audio2-public-fixture.ts', 'docs/development/contracts/N02-RELIABLE-OUTPUTS.md', 'schemas/native-audio-delivery-receipt.json', ...Object.keys(control.metafile!.inputs), ...Object.keys(worker.metafile!.inputs), ...Object.keys(browser.metafile!.inputs), ...fixture.files, rust.report, ...Object.keys(rust.binaries)])].filter(p => !p.startsWith('<') && p !== 'ordinary-reliable-control.ts');
const hashes = Object.fromEntries(sources.map(p => [p, hashFile(p)]));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(resolve('node_modules/electron/dist/electron.exe'), [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let stdout = '', stderr = ''; child.stdout.on('data', d => stdout += d); child.stderr.on('data', d => stderr += d);
const timer = setTimeout(() => child.kill(), 90000);
const exit = await new Promise<number | null>((yes, no) => { child.once('error', no); child.once('exit', yes); }).finally(() => clearTimeout(timer));
write('process.json', JSON.stringify({ exit, stdout, stderr }, null, 2));
let probe: {status:string;records:unknown[];error?:string};
try { probe = JSON.parse(readFileSync(join(out, 'probe.json'), 'utf8')); } catch { probe = { status: 'FAIL', records: [], error: 'Missing probe result' }; }
const changedInputs = Object.entries(hashes).filter(([p, hash]) => hashFile(p) !== hash);
const status = exit === 0 && probe.status === 'PASS' && !changedInputs.length ? 'PASS' : 'FAIL';
const artifacts = [...files, join(out,'probe.json'), join(out,'renderer.js'), join(out,'control/main.mjs'), join(out,'native-session-worker/worker.js'), join(fixture.root,'.aigame/local/player-saves/proof.json')].filter(existsSync);
const artifactHashes = Object.fromEntries(artifacts.map(p => [p,hashFile(p)]));
write('result.json', JSON.stringify({identity:'engine-ordinary-reliable-outputs/1',task:'N02-03',status,probe,hashes,artifactHashes,changedInputs,rust:rust.report,physicalSound:'NOT_MEASURED',visualFrame:'CONTROLLED_HELD_RAF',actualSdk:true,actualWorker:true,actualWebAudio:true,fullWorkbench:false}, null, 2));
console.log(JSON.stringify({out,status,cases:probe.records.length,error:probe.error})); assert.equal(status,'PASS');
