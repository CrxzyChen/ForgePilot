import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  existsSync,
  cpSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const uiBaselinePath = process.argv[2]!;
assert(uiBaselinePath, 'Pass current UI binary binding receipt');
const uiBaseline = JSON.parse(readFileSync(uiBaselinePath, 'utf8'));
assert.equal(
  hashFile('target/debug/ui-runtime-v2.exe'),
  uiBaseline.cases[0].details.processBinary.sha256,
);
for (const [path, hash] of Object.entries(uiBaseline.hashes))
  if (
    path.replaceAll('\\', '/').startsWith('crates/ui/') ||
    [
      'Cargo.toml',
      'Cargo.lock',
      'rust-toolchain.toml',
      '.cargo/config.toml',
    ].includes(path)
  )
    assert.equal(hashFile(path), hash, path);

mkdirSync('artifacts/engine-functional/r16-warm-font-electron', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-warm-font-electron/run-'),
);
const root = join(out, 'project');
const fontCopy = join(out, 'font.ttf');
copyFileSync('third-party/ai-game-sans-sc/AIGameSansSC.ttf', fontCopy);
cpSync(
  'artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',
  root,
  { recursive: true },
);
const path = (s: string) => JSON.stringify(resolve(s));
const hashes = new Set<string>([
  'scripts/engine/check-r16-warm-font-electron.ts',
  'scripts/engine/evidence.ts',
  'package-lock.json',
  'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  rust.report,
  uiBaselinePath,
  ...Object.keys(rust.binaries),
  'target/debug/ui-runtime-v2.exe',
]);
const files: string[] = [fontCopy];
async function bundle(options: Parameters<typeof build>[0]) {
  const result = await build({
    ...options,
    metafile: true,
    bundle: true,
    logLevel: 'silent',
  });
  for (const p of Object.keys(result.metafile!.inputs))
    if (!p.startsWith('<')) hashes.add(p);
  files.push(options.outfile!);
}
await bundle({
  entryPoints: ['studio/electron/preload.ts'],
  outfile: join(out, 'preload.cjs'),
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  external: ['electron'],
});
await bundle({
  entryPoints: ['studio/workspace/runtime-session-worker.ts'],
  outfile: join(out, 'native-session-worker/worker.js'),
  platform: 'node',
  format: 'esm',
  packages: 'external',
});
await bundle({
  outfile: join(out, 'renderer.js'),
  platform: 'browser',
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import {NativeUiPresentationResourcesV2} from ${path('studio/electron/renderer/native-ui-resources-v2.ts')};
import {NativeUiViewV2} from ${path('studio/electron/renderer/native-ui-view-v2.ts')};
import {NativeUiPublicationReceiverV2} from ${path('studio/presentation/native-ui-publication-v2.ts')};
const api=window.aiGameStudio.workspace,project=${JSON.stringify(root)};
let summary,receiver,unsubscribe,resources,fail=false;const frames=[],errors=[];
window.addEventListener('error',event=>{errors.push(event.message);event.preventDefault();});
async function call(name,args={}){const result=await api.nativeUi(project,'runtime.ui.'+name,{token:summary?.token,...args});if(!result.ok)throw Object.assign(Error(result.error.message),{code:result.error.code});return result.value;}
let production,productionRoot;
window.probe={
async productionOpen(){
 const opened=await api.nativeUi(project,'runtime.ui.open_document',{id:'ui:main',viewport:[1280,720]});if(!opened.ok)throw Error(opened.error.message);
 productionRoot=document.createElement('div');productionRoot.className='native-ui-surface';productionRoot.style.cssText='position:relative;width:1280px;height:720px';document.body.append(productionRoot);
 production=new NativeUiViewV2(productionRoot,project,opened.value,{deliver(){},resetGameInput(){},failed(error){errors.push(String(error));}});
 await production.start();
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const row=productionRoot.querySelector('[data-ui-id="row-000"]');const canvas=row.querySelector('canvas');const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))).map(v=>v.toString(16).padStart(2,'0')).join('');
 return {token:opened.value.token,work:production.work,text:row.getAttribute('aria-label'),ink:pixels.filter((v,i)=>i%4===3&&v>0).length,sha,dpr:devicePixelRatio};
},
async productionClose(){await production.dispose();const work=production.work;productionRoot.remove();return work;},
async verifiedDenied(token,id,root=project){return api.nativeUiFontVerification(root,token,id);},

async ownedPayloads(){
 const seen=[];const read=async id=>{const r=await api.nativeUiResource(project,summary.token,id);if(!r.ok)throw Error(r.error.message);seen.push({payload:r.value,backingBytes:r.value.bytes.buffer.byteLength,viewBytes:r.value.bytes.byteLength});return r.value;};
 const a=new NativeUiPresentationResourcesV2(summary,read,'transferred');await a.load();
 const cold={backingBytes:seen.reduce((n,r)=>n+r.backingBytes,0),viewBytes:seen.reduce((n,r)=>n+r.viewBytes,0),work:a.work,cjk:a.coverage.supports(0x56fd),detached:seen.every(r=>r.payload.bytes.byteLength===0)};
 const canvas=new OffscreenCanvas(128,32),ctx=canvas.getContext('2d');ctx.font='16px "'+a.family+'"';ctx.fillText('中国Game',0,20);const ink=[...ctx.getImageData(0,0,128,32).data].filter((v,i)=>i%4===3&&v>0).length;
 const b=new NativeUiPresentationResourcesV2(summary,read,'transferred');await b.load();const warm={work:b.work,detached:seen.every(r=>r.payload.bytes.byteLength===0)};a.dispose();b.dispose();
 const invalid=[];
 for(const mode of ['hash','kind']){let payload,backingBytes;const bad=new NativeUiPresentationResourcesV2({...summary,images:[]},async id=>{payload=await read(id);backingBytes=payload.bytes.buffer.byteLength;if(mode==='hash')payload.bytes[0]^=1;else payload={...payload,kind:'image'};return payload;},'transferred');const error=await bad.load().then(()=>null,e=>e.message);invalid.push({mode,error,backingBytes,detached:payload.bytes.byteLength===0,work:bad.work});}
 const late=await read(summary.font.id),lateBytes=late.bytes.buffer.byteLength;let complete;const pending=new NativeUiPresentationResourcesV2({...summary,images:[]},()=>new Promise(r=>{complete=r;}),'transferred');const loading=pending.load().then(()=>null,e=>e.message);pending.dispose();complete(late);const cancellation={backingBytes:lateBytes,error:await loading,detached:late.bytes.byteLength===0,work:pending.work};
 const borrowedPayloads=[];const borrowed=new NativeUiPresentationResourcesV2(summary,async id=>{const p=await read(id);borrowedPayloads.push(p);return p;});await borrowed.load();borrowed.dispose();const retained=borrowedPayloads.map(p=>p.bytes.byteLength);
 return{cold,warm,ink,invalid,cancellation,retained,closed:b.work};
},
async sharedFont(){
 const read=async id=>{const r=await api.nativeUiResource(project,summary.token,id);if(!r.ok)throw Error(r.error.message);return r.value;};
 const records=[];let firstFace;
 for(let i=0;i<6;i++){
  const a=new NativeUiPresentationResourcesV2(summary,read);await a.load();const b=new NativeUiPresentationResourcesV2(summary,read);await b.load();
  const face=[...document.fonts].find(f=>f.family===a.family);firstFace??=face;
  const live={a:a.work,b:b.work,sameFace:face===firstFace,sameFamily:a.family===b.family};a.dispose();a.dispose();const retained={work:b.work,has:document.fonts.has(face)};b.dispose();records.push({live,retained,closed:b.work,registered:document.fonts.has(face)});
 }
 // Deterministically retire between cache acquisition and its caller resuming.
 // A warm immutable face may survive, but a closed view must not retain a lease.
 const cached=await read(summary.font.id);const pending=new NativeUiPresentationResourcesV2({...summary,images:[]},async()=>cached);const add=document.fonts.add.bind(document.fonts);document.fonts.add=face=>{const value=add(face);queueMicrotask(()=>pending.dispose());return value;};
 let canceled;try{await pending.load();canceled='UNEXPECTED_SUCCESS';}catch(e){canceled=e.message;}finally{delete document.fonts.add;}
 const after=pending.work;pending.dispose();return{records,canceled,after};
},
async resources(){
const read=async id=>{const r=await api.nativeUiResource(project,summary.token,id);if(!r.ok)throw Object.assign(Error(r.error.message),{code:r.error.code});return r.value;};
resources=new NativeUiPresentationResourcesV2(summary,read);await resources.load();
const bitmap=resources.image(summary.images[0].id);const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);
const pixels=[[4,4],[12,4],[4,12],[12,12]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data));
const text=document.createElement('canvas');text.width=300;text.height=80;const t=text.getContext('2d');t.font='24px "'+resources.family+'"';t.fillText('已提交 中文界面',0,40);const ink=Array.from(t.getImageData(0,0,300,80).data).filter((v,i)=>i%4===3&&v>0).length;
const state={work:resources.work,pixels,ink,fontReady:document.fonts.check('24px "'+resources.family+'"'),cjk:resources.coverage.supports(0x4e00),missing:resources.coverage.supports(0x10ffff)};
resources.dispose();state.disposed=resources.work;state.closedBitmapWidth=bitmap.width;
const bad=new NativeUiPresentationResourcesV2(summary,async id=>{const payload=await read(id);payload.bytes[0]^=1;return payload;});
try{await bad.load();throw Error('corrupt payload accepted');}catch(e){if(e.message!=='NATIVE_UI_RESOURCE_CHANGED')throw e;state.corruptRejected=true;}state.corruptDisposed=bad.work;
const pending=new NativeUiPresentationResourcesV2(summary,read);const loading=pending.load().then(()=>{throw Error('disposed load succeeded');},e=>e.message);pending.dispose();state.cancelled=await loading;state.pendingDisposed=pending.work;
return state;},
async denied(){const results=[];for(const [root,token,id]of[[project,summary.token,'image:unknown'],[project,'stale',summary.font.id],[project+'/other',summary.token,summary.font.id],[project,summary.token,'../escape']]){const r=await api.nativeUiResource(root,token,id);if(r.ok)throw Error('invalid resource accepted');results.push(r.error.code);}return results;},
async open(){fail=false;const result=await api.nativeUi(project,'runtime.ui.open_document',{id:'ui:main',viewport:[1280,720]});if(!result.ok)throw Error(result.error.message);summary=result.value;receiver=new NativeUiPublicationReceiverV2({token:summary.token,documentSha256:summary.source.sha256,nodes:summary.nodes,observeWork:summary.observeWork});unsubscribe=await api.subscribeNativeUi(project,summary.token,p=>{if(fail){errors.push('CONTROLLED_UI2_CONSUMER_FAILURE');throw Error('CONTROLLED_UI2_CONSUMER_FAILURE');}receiver.apply(p);frames.push(p);});await call('snapshot');return this.state();},state(){return{summary,frames,errors,nodes:receiver.snapshot()};},async resize(){return call('resize',{viewport:[1200,720]});},async reject(){fail=true;try{await this.resize();throw Error('Unexpected successful publication');}catch(error){if(error.message==='Unexpected successful publication')throw error;return{code:error.code,message:error.message};}},async close(){unsubscribe?.();receiver.close();await call('close').catch(error=>{if(error.code!=='NATIVE_UI_SESSION_STALE')throw error;});}};
`,
  },
});
writeFileSync(
  join(out, 'index.html'),
  '<html><head><link rel="stylesheet" href="renderer.css"></head><body><script src="renderer.js"></script></body></html>',
);
files.push(join(out, 'index.html'),join(out,'renderer.css'));
const main = join(out, 'control/main.mjs');
await bundle({
  outfile: main,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  external: ['electron'],
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import assert from 'node:assert/strict';import {writeFileSync,readFileSync,renameSync} from 'node:fs';import {app,BrowserWindow,ipcMain} from 'electron';
import {StudioCommandRegistry} from ${path('studio/workspace/studio-command-registry.ts')};
import {NativeSessionHost} from ${path('studio/workspace/session-host-service.ts')};
import {IPC_CHANNELS} from ${path('studio/electron/contracts.ts')};
import {commandResult} from ${path('studio/commands/command-result.ts')};
import {dispatchNativeUi,dispatchNativeUiResource,dispatchNativeUiFontVerification} from ${path('studio/electron/native-ui-command-bridge.ts')};
import {trustedCommandHandler} from ${path('studio/electron/command-handler.ts')};
const out=${JSON.stringify(out)},root=${JSON.stringify(root)};
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:${path('target/debug/kernelctl.exe')},worldRuntimePath:${path('target/debug/game-runtime.exe')},playerExecutablePath:${path('target/debug/ai-game-player.exe')},uiFontPath:${JSON.stringify(fontCopy)}});
app.setPath('userData',out+'/user-data');app.on('window-all-closed',()=>{});let win;const acks=[],sent=[],transfers=[],verifications=[];
const bind=(channel,fn)=>ipcMain.handle(channel,(event,...args)=>commandResult(()=>{assert.equal(event.sender,win.webContents);return fn(...args);}));
bind(IPC_CHANNELS.workspaceNativeUi,(project,name,input)=>dispatchNativeUi(registry,root,project,name,input,()=>true));
import {pathToFileURL} from 'node:url';
import {registerNativeUiResourceReply} from ${path('studio/electron/native-ui-resource-reply.ts')};
registerNativeUiResourceReply(ipcMain,pathToFileURL(out+'/index.html').href,async(project,token,id)=>{const resource=await dispatchNativeUiResource(registry,root,project,token,id,()=>true);transfers.push({token,id,kind:resource.kind,bytes:resource.bytes.byteLength});return resource;});
ipcMain.handle(IPC_CHANNELS.workspaceNativeUiFontVerification,trustedCommandHandler(pathToFileURL(out+'/index.html').href,async(project,token,id)=>{const proof=await dispatchNativeUiFontVerification(registry,root,project,token,id,()=>true);verifications.push(proof);return proof;}));
bind(IPC_CHANNELS.workspaceNativeUiWatch,(project,token,active)=>{assert.equal(project,root);registry.watchNativeUi(token,active);return{watching:active};});
bind(IPC_CHANNELS.workspaceNativeUiAck,(project,token,sequence)=>{assert.equal(project,root);acks.push({token,sequence});registry.ackNativeUi(token,sequence);return{acknowledged:true};});
registry.onNativeUiPublication(value=>{sent.push(value);win.webContents.send(IPC_CHANNELS.workspaceNativeUiState,{projectRoot:root,value});});
app.whenReady().then(async()=>{const cases=[];let failure;
try{await registry.executeAsync('runtime.start',{ticks:1,continuous:false});win=new BrowserWindow({show:false,width:1280,height:720,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false}});await win.loadFile(out+'/index.html');
const opened=await win.webContents.executeJavaScript('window.probe.open()');assert.equal(opened.summary.version,'native-ui-view/2');assert.equal(opened.nodes.length,24);assert.equal(opened.nodes.find(n=>n.id==='row-000').text,'已提交');assert.equal(acks.length,1);cases.push({id:'real-preload-ui2-reset-delivery',status:'PASS',retained:opened.nodes.length});
const owned=await win.webContents.executeJavaScript('window.probe.ownedPayloads()');writeFileSync(out+'/owned-payloads.json',JSON.stringify(owned,null,2));assert(owned.cold.detached&&owned.cold.cjk&&owned.warm.detached);assert(owned.ink>100);assert.equal(owned.cold.viewBytes,17834600+opened.summary.images[0].encodedBytes);assert.equal(owned.cold.work.releasedPayloadBytes,owned.cold.backingBytes);assert.equal(owned.warm.work.releasedPayloadBytes,owned.cold.work.releasedPayloadBytes);assert.equal(owned.warm.work.sharedFont.registeredOwners,2);assert.equal(owned.closed.sharedFont.registeredOwners,0);assert.deepEqual(owned.invalid.map(r=>r.error),['NATIVE_UI_RESOURCE_CHANGED','NATIVE_UI_FONT_INVALID']);assert(owned.invalid.every(r=>r.detached&&!r.work.fontRegistered&&r.work.releasedPayloadBytes===r.backingBytes));assert.equal(owned.cancellation.error,'NATIVE_UI_VIEW_CLOSED');assert(owned.cancellation.detached&&!owned.cancellation.work.fontRegistered);assert.equal(owned.cancellation.work.releasedPayloadBytes,owned.cancellation.backingBytes);assert.deepEqual(owned.retained,[17834600,opened.summary.images[0].encodedBytes]);cases.push({id:'cold-warm-corrupt-invalid-cancelled-exclusive-payloads-retire-and-borrowed-bytes-remain',status:'PASS',details:owned});
const resources=await win.webContents.executeJavaScript('window.probe.resources()');assert.deepEqual(resources.pixels,[[255,0,0,255],[0,255,0,255],[0,0,255,255],[255,255,255,255]]);assert(resources.ink>100);assert(resources.fontReady&&resources.cjk&&!resources.missing);assert.equal(resources.work.decodes,1);assert.equal(resources.work.images,1);assert.equal(resources.work.decodedBytes,1024);assert.equal(resources.closedBitmapWidth,0);assert.equal(resources.disposed.fontRegistered,false);assert.equal(resources.disposed.decodedBytes,0);assert(resources.corruptRejected);assert.equal(resources.corruptDisposed.fontRegistered,false);assert.equal(resources.cancelled,'NATIVE_UI_VIEW_CLOSED');assert.equal(resources.pendingDisposed.fontRegistered,false);cases.push({id:'real-preload-pinned-font-chinese-ink-image-pixels-and-resource-release',status:'PASS',details:resources});
const shared=await win.webContents.executeJavaScript('window.probe.sharedFont()');for(const r of shared.records){assert(r.live.sameFace&&r.live.sameFamily);assert.equal(r.live.a.sharedFont.entries,1);assert.equal(r.live.a.sharedFont.realizations,1);assert.equal(r.live.a.sharedFont.registeredOwners,2);assert.equal(r.retained.work.sharedFont.registeredOwners,1);assert(r.retained.has);assert.equal(r.closed.sharedFont.entries,1);assert.equal(r.closed.sharedFont.encodedBytes,17834600);assert.equal(r.closed.sharedFont.registeredOwners,0);assert.equal(r.closed.sharedFont.pendingLoads,0);assert.equal(r.registered,false);}assert.equal(shared.canceled,'NATIVE_UI_VIEW_CLOSED');assert.equal(shared.after.sharedFont.registeredOwners,0);assert.equal(shared.after.fontRegistered,false);cases.push({id:'one-content-pinned-face-six-reopens-two-owners-and-acquisition-retirement',status:'PASS',details:shared});
const denied=await win.webContents.executeJavaScript('window.probe.denied()');assert.deepEqual(denied,['NATIVE_UI_IMAGE_RESOURCE','NATIVE_UI_SESSION_STALE','WORKSPACE_CHANGED','NATIVE_UI_RESOURCE_INVALID']);cases.push({id:'resource-semantic-id-token-and-workspace-isolation',status:'PASS',details:denied});
const reading=registry.nativeUiResource(opened.summary.token,opened.summary.font.id);await assert.rejects(registry.nativeUiResource(opened.summary.token,opened.summary.images[0].id),e=>e.code==='NATIVE_UI_RESOURCE_BUSY');await reading;cases.push({id:'one-cold-resource-read-lane',status:'PASS'});
const imagePath=root+'/assets/neutral-ui.png';const original=readFileSync(imagePath);const altered=Buffer.from(original);altered[altered.length-1]^=1;writeFileSync(imagePath,altered);try{await assert.rejects(registry.nativeUiResource(opened.summary.token,opened.summary.images[0].id),e=>e.code==='NATIVE_UI_RESOURCE_CHANGED');}finally{writeFileSync(imagePath,original);}cases.push({id:'host-resource-rehash-detects-post-admission-change',status:'PASS'});
await win.webContents.executeJavaScript('window.probe.resize()');assert.equal(acks.length,2);assert.equal(sent[1].baseSequence,sent[0].sequence);cases.push({id:'real-preload-ui2-sequential-ack',status:'PASS'});
const rejected=await win.webContents.executeJavaScript('window.probe.reject()');assert.equal(rejected.code,'NATIVE_UI_DELIVERY_RETIRED');assert.equal(acks.length,2);assert.equal(await registry.executeNativeUi('runtime.ui.current'),null);const state=await win.webContents.executeJavaScript('window.probe.state()');assert(state.errors.some(e=>e.includes('CONTROLLED_UI2_CONSUMER_FAILURE')));cases.push({id:'throwing-consumer-is-not-acknowledged-and-host-retires',status:'PASS'});
await win.webContents.executeJavaScript('window.probe.close()');
const reopened=await win.webContents.executeJavaScript('window.probe.open()');const retiredRead=registry.nativeUiResource(reopened.summary.token,reopened.summary.font.id);const retiredCheck=assert.rejects(retiredRead,e=>e.code==='NATIVE_UI_SESSION_STALE');await registry.executeNativeUi('runtime.ui.close',{token:reopened.summary.token});await retiredCheck;cases.push({id:'close-retires-in-flight-resource-read',status:'PASS'});
// A fresh renderer document exercises the ordinary view's actual cold path first.
win.destroy();win=new BrowserWindow({show:false,useContentSize:true,width:1280,height:720,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false}});await win.loadFile(out+'/index.html');
const startTransfer=transfers.length,startVerification=verifications.length,production=[];
for(let i=0;i<3;i++){
 const live=await win.webContents.executeJavaScript('window.probe.productionOpen()');
 try{assert.equal(live.text,'已提交');assert(live.ink>0);assert.equal(live.work.resources.sharedFont.realizations,1);assert.equal(live.work.resources.fontVerifications,i===0?0:1);if(i)assert.equal(live.sha,production[0].live.sha);const image=await win.webContents.capturePage();writeFileSync(out+'/production-'+i+'.png',image.toPNG());const bitmap=image.toBitmap();let nonwhite=0;for(let p=0;p<bitmap.length;p+=4)if(bitmap[p]<240&&bitmap[p+1]<240&&bitmap[p+2]<240)nonwhite++;assert(nonwhite>10000,'PRODUCTION_COMPOSED_CAPTURE_BLANK');live.composedNonwhitePixels=nonwhite;}
 finally{const closed=await win.webContents.executeJavaScript('window.probe.productionClose()');assert.equal(closed.resources.sharedFont.registeredOwners,0);assert.equal(closed.resources.fontRegistered,false);production.push({live,closed});}
}
const actualTransfers=transfers.slice(startTransfer),actualVerifications=verifications.slice(startVerification);
assert.equal(actualTransfers.filter(r=>r.kind==='font').length,1);assert.equal(actualTransfers.filter(r=>r.kind==='font')[0].bytes,17834600);assert.equal(actualVerifications.length,2);assert.deepEqual(actualVerifications.map(r=>r.token),production.slice(1).map(r=>r.live.token));assert(actualVerifications.every(r=>!('bytes'in r)&&r.version==='native-ui-font-verification/1'));
writeFileSync(out+'/production-views.json',JSON.stringify({production,transfers:actualTransfers,verifications:actualVerifications},null,2));cases.push({id:'ordinary-view-cold-warm-real-preload-one-font-payload-two-verifications',status:'PASS',fontPayloads:1,verifiedWarmOwners:2,unchangedPixels:true});
const active=await win.webContents.executeJavaScript('window.probe.open()');const token=active.summary.token,id=active.summary.font.id;
const deniedWarm=[];for(const args of [[production[0].live.token,id],[token,'image:unknown'],[token,id,root+'/other']]){const r=await win.webContents.executeJavaScript('window.probe.verifiedDenied('+args.map(v=>JSON.stringify(v)).join(',')+')');assert(!r.ok);deniedWarm.push(r.error.code);}assert.deepEqual(deniedWarm,['NATIVE_UI_SESSION_STALE','NATIVE_UI_FONT_CHANGED','WORKSPACE_CHANGED']);
const verification=registry.nativeUiFontVerification(token,id);await assert.rejects(registry.nativeUiResource(token,id),e=>e.code==='NATIVE_UI_RESOURCE_BUSY');await verification;
const readingWarm=registry.nativeUiResource(token,id);await assert.rejects(registry.nativeUiFontVerification(token,id),e=>e.code==='NATIVE_UI_RESOURCE_BUSY');await readingWarm;cases.push({id:'warm-preload-isolation-and-shared-resource-read-lane',status:'PASS',deniedWarm});
const fontPath=${JSON.stringify(fontCopy)},originalFont=readFileSync(fontPath);try{const changed=Buffer.from(originalFont);changed[200]^=1;writeFileSync(fontPath,changed);await assert.rejects(registry.nativeUiFontVerification(token,id),e=>e.code==='NATIVE_UI_RESOURCE_CHANGED');}finally{writeFileSync(fontPath,originalFont);}
renameSync(fontPath,fontPath+'.missing');try{await assert.rejects(registry.nativeUiFontVerification(token,id),e=>e.code==='ENOENT');}finally{renameSync(fontPath+'.missing',fontPath);}
const retiring=registry.nativeUiFontVerification(token,id);const rejection=assert.rejects(retiring,e=>e.code==='NATIVE_UI_SESSION_STALE');await registry.executeNativeUi('runtime.ui.close',{token});await rejection;cases.push({id:'actual-host-warm-tamper-missing-and-inflight-close-fail',status:'PASS'});

}catch(error){failure=String(error.stack??error);}finally{await registry.executeAsync('runtime.stop',{}).catch(()=>{});registry.dispose();await NativeSessionHost.shutdownIdleWorkers();win?.destroy();writeFileSync(out+'/electron-result.json',JSON.stringify({status:failure?'FAIL':'PASS',cases,failure,sent,acks,versions:process.versions},null,2));app.exit(failure?1:0);}});
`,
  },
});
const electron = createRequire(import.meta.url)('electron') as string;
hashes.add(electron);
for (const file of readdirSync(root, {
  recursive: true,
  withFileTypes: true,
}).filter((e) => e.isFile()))
  hashes.add(join(file.parentPath, file.name));
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'warm-font-electron',
  'REAL_PRELOAD_REGISTRY_AND_PRODUCTION_VIEW_WARM_FONT_NOT_STUDIO_RSS',
  [
    {
      id: 'real-electron-preload-ui2-reset-delta-and-failed-consumer',
      async run() {
        const started = Date.now();
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        const child = spawn(electron, [main], {
          windowsHide: true,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '',
          stderr = '';
        child.stdout.on('data', (data) => {
          stdout = (stdout + data).slice(-65536);
        });
        child.stderr.on('data', (data) => {
          stderr = (stderr + data).slice(-65536);
        });
        const timer = setTimeout(() => child.kill(), 60000);
        const exit = await new Promise<number | null>((yes, no) => {
          child.on('close', yes);
          child.on('error', no);
        }).finally(() => clearTimeout(timer));
        const log = join(out, 'process.json');
        writeFileSync(
          log,
          JSON.stringify(
            {
              executable: electron,
              args: [main],
              exit,
              stdout,
              stderr,
              elapsedMs: Date.now() - started,
            },
            null,
            2,
          ),
        );
        files.push(log);
        const receipt = join(out, 'electron-result.json');
        assert(existsSync(receipt), JSON.stringify({ exit, stdout, stderr }));
        files.push(receipt);
        for (const name of ['production-views.json','production-0.png','production-1.png','production-2.png']) if(existsSync(join(out,name))) files.push(join(out,name));
        if(existsSync(join(out,'owned-payloads.json'))) files.push(join(out,'owned-payloads.json'));
        const result = JSON.parse(readFileSync(receipt, 'utf8'));
        assert.equal(exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cases.length, 13);
        assert(
          result.cases.every((c: { status: string }) => c.status === 'PASS'),
        );
        return { receipt, actualCases: 13, versions: result.versions };
      },
    },
  ],
  [...hashes],
  () => files,
);
