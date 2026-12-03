import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import {
  existsSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";

import { hashFile, runEngineGate } from "../engine/evidence.ts";

// Current targeted build receipts replace the superseded whole-workspace receipt.
// Keep all original UI source/binary assertions and every runtime behavior assertion.
const receipts=['artifacts/engine-product/N08/studio-commit-clock-build-l5QO0r/result.json','artifacts/engine-product/N08/player-commit-endpoint-build-NpeklQ/result.json'];
const currentBindings:Record<string,string>={};
const rust={report:receipts[0]!,hashes:{} as Record<string,string>,binaries:{} as Record<string,string>};
for(const path of receipts){const r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.changedInputs,[]);Object.assign(currentBindings,r.hashes,r.binaries);for(const run of r.runs){assert.equal(run.status,'PASS');assert.equal(hashFile(run.log),run.logHash);}for(const[p,h]of Object.entries(r.hashes))rust.hashes[p.replaceAll('\\','/').replace(/^D:\/game-creator\//,'')]=h as string;Object.assign(rust.binaries,r.binaries);}

for(const[p,h]of Object.entries(currentBindings))assert.equal(hashFile(p),h,p);
const uiBaselinePath = 'artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json';
const uiBaseline = JSON.parse(readFileSync(uiBaselinePath,'utf8'));
assert.equal(hashFile('target/debug/ui-runtime-v2.exe'),uiBaseline.cases[0].details.processBinary.sha256);
for(const [path,hash] of Object.entries(uiBaseline.hashes))
  if(path.replaceAll('\\','/').startsWith('crates/ui/') || ['Cargo.toml','Cargo.lock','rust-toolchain.toml','.cargo/config.toml'].includes(path))assert.equal(hashFile(path),path==='Cargo.toml'||path==='Cargo.lock'?rust.hashes[path]:hash,path);

mkdirSync("artifacts/engine-functional/N08/ui2-paint-reuse-safety", {
  recursive: true,
});
const out = mkdtempSync(
  resolve("artifacts/engine-functional/N08/ui2-paint-reuse-safety/run-"),
);
const root = join(out, "project");
cpSync(
  "artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio",
  root,
  { recursive: true },
);
const path = (s: string) => JSON.stringify(resolve(s));
const hashes = new Set<string>([
  "scripts/engine/check-r16-ui2-paint-reuse-safety.ts",
  "scripts/engine/evidence.ts",
  "Cargo.toml",
  "Cargo.lock",
  "package-lock.json",
  "third-party/ai-game-sans-sc/AIGameSansSC.ttf",
  ...receipts,
  process.argv[1]!,
  uiBaselinePath,
  ...Object.keys(rust.binaries),
  "target/debug/ui-runtime-v2.exe",
]);
const files: string[] = [];
async function bundle(options: Parameters<typeof build>[0]) {
  const result = await build({
    ...options,
    metafile: true,
    bundle: true,
    logLevel: "silent",
  });
  for (const p of Object.keys(result.metafile!.inputs))
    if (!p.startsWith("<")) hashes.add(p);
  files.push(options.outfile!);
}
await bundle({
  entryPoints: ["studio/electron/preload.ts"],
  outfile: join(out, "preload.cjs"),
  platform: "node",
  format: "cjs",
  packages: "external",
  external: ["electron"],
});
await bundle({
  entryPoints: ["studio/workspace/runtime-session-worker.ts"],
  outfile: join(out, "native-session-worker/worker.js"),
  platform: "node",
  format: "esm",
  packages: "external",
});
await bundle({entryPoints:["studio/runtime-host/adapters/native-ui-process-worker.ts"],outfile:join(out,"native-ui-process-worker/worker.js"),platform:"node",format:"esm",packages:"external"});
await bundle({
  outfile: join(out, "renderer.js"),
  platform: "browser",
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import {NativeUiPublicationReceiverV2} from ${path("studio/presentation/native-ui-publication-v2.ts")};
import {NativeUiSurfaceV2} from ${path("studio/electron/renderer/native-ui-surface-v2.ts")};
import {NativeUiPresentationResourcesV2} from ${path("studio/electron/renderer/native-ui-resources-v2.ts")};
const allCanvases=new Set(),create=document.createElement.bind(document);document.createElement=(name,...args)=>{const element=create(name,...args);if(name==='canvas')allCanvases.add(element);return element;};
const paintRoot=create('div');paintRoot.style.setProperty('--native-ui2-text','#ffffff');document.body.appendChild(paintRoot);let surface,resources,atomic,before,prepared=new Set();
const pixels=()=>[...paintRoot.querySelectorAll('canvas')].map(c=>c.toDataURL());
const draw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(...args){if(fail&&this.canvas.className==='native-ui2-pixels'){prepared.add(this.canvas);if(prepared.size===2)throw Error('CONTROLLED_UI2_CONSUMER_FAILURE');}return Reflect.apply(draw,this,args);};
const api=window.aiGameStudio.workspace,project=${JSON.stringify(root)};
let summary,receiver,unsubscribe,fail=false;const frames=[],errors=[];
window.addEventListener('error',event=>{errors.push(event.message);event.preventDefault();});
async function call(name,args={}){const result=await api.nativeUi(project,'runtime.ui.'+name,{token:summary?.token,...args});if(!result.ok)throw Object.assign(Error(result.error.message),{code:result.error.code});return result.value;}
window.probe={async open(){const result=await api.nativeUi(project,'runtime.ui.open_document',{id:'ui:main',viewport:[1280,720]});if(!result.ok)throw Error(result.error.message);summary=result.value;resources=new NativeUiPresentationResourcesV2(summary,async id=>{const r=await api.nativeUiResource(project,summary.token,id);if(!r.ok)throw Error(r.error.message);return r.value;});await resources.load();surface=new NativeUiSurfaceV2(paintRoot,resources);receiver=new NativeUiPublicationReceiverV2({token:summary.token,documentSha256:summary.source.sha256,nodes:summary.nodes,observeWork:summary.observeWork});unsubscribe=await api.subscribeNativeUi(project,summary.token,p=>{const value=receiver.apply(p);try{surface.apply(value,receiver);}catch(e){atomic={sameMarkup:before.html===paintRoot.innerHTML,samePixels:JSON.stringify(before.pixels)===JSON.stringify(pixels()),prepared:prepared.size};errors.push(e.message);surface.dispose();resources.dispose();throw e;}frames.push(p);});await call('snapshot');return this.state();},state(){return{summary,frames,errors,nodes:receiver.snapshot(),work:surface.work,atomic,retired:[...allCanvases].map(c=>({width:c.width,height:c.height,connected:c.isConnected}))};},async resize(width=640){return call('resize',{viewport:[width,720]});},async reject(){before={html:paintRoot.innerHTML,pixels:pixels()};fail=true;try{await this.resize(620);throw Error('Unexpected successful publication');}catch(error){if(error.message==='Unexpected successful publication')throw error;return{code:error.code,message:error.message};}},async close(){unsubscribe?.();surface.dispose();resources.dispose();receiver.close();await call('close').catch(error=>{if(error.code!=='NATIVE_UI_SESSION_STALE')throw error;});}};
`,
  },
});
writeFileSync(
  join(out, "index.html"),
  '<html><body><script src="renderer.js"></script></body></html>',
);
files.push(join(out, "index.html"));
const main = join(out, "control/main.mjs");
await bundle({
  outfile: main,
  platform: "node",
  format: "esm",
  packages: "external",
  external: ["electron"],
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {app,BrowserWindow,ipcMain} from 'electron';
import {StudioCommandRegistry} from ${path("studio/workspace/studio-command-registry.ts")};
import {NativeSessionHost} from ${path("studio/workspace/session-host-service.ts")};
import {IPC_CHANNELS} from ${path("studio/electron/contracts.ts")};
import {commandResult} from ${path("studio/commands/command-result.ts")};
import {dispatchNativeUi,dispatchNativeUiResource,dispatchNativeUiFontVerification} from ${path("studio/electron/native-ui-command-bridge.ts")};
const out=${JSON.stringify(out)},root=${JSON.stringify(root)};
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:${path("target/debug/kernelctl.exe")},worldRuntimePath:${path("target/debug/game-runtime.exe")},playerExecutablePath:${path("target/debug/ai-game-player.exe")},uiFontPath:${path("third-party/ai-game-sans-sc/AIGameSansSC.ttf")}});
app.setPath('userData',out+'/user-data');app.on('window-all-closed',()=>{});let win;const acks=[],sent=[];
const bind=(channel,fn)=>ipcMain.handle(channel,(event,...args)=>commandResult(()=>{assert.equal(event.sender,win.webContents);return fn(...args);}));
bind(IPC_CHANNELS.workspaceNativeUi,(project,name,input)=>dispatchNativeUi(registry,root,project,name,input,()=>true));
bind(IPC_CHANNELS.workspaceNativeUiFontVerification,(project,token,id)=>dispatchNativeUiFontVerification(registry,root,project,token,id,()=>true));
import {pathToFileURL} from 'node:url';
import {registerNativeUiResourceReply} from ${path('studio/electron/native-ui-resource-reply.ts')};
registerNativeUiResourceReply(ipcMain,pathToFileURL(out+'/index.html').href,(project,token,id)=>dispatchNativeUiResource(registry,root,project,token,id,()=>true));
bind(IPC_CHANNELS.workspaceNativeUiWatch,(project,token,active)=>{assert.equal(project,root);registry.watchNativeUi(token,active);return{watching:active};});
bind(IPC_CHANNELS.workspaceNativeUiAck,(project,token,sequence)=>{assert.equal(project,root);acks.push({token,sequence});registry.ackNativeUi(token,sequence);return{acknowledged:true};});
registry.onNativeUiPublication(value=>{sent.push(value);win.webContents.send(IPC_CHANNELS.workspaceNativeUiState,{projectRoot:root,value});});
app.whenReady().then(async()=>{const cases=[];let failure;
try{await registry.executeAsync('runtime.start',{ticks:1,continuous:false});win=new BrowserWindow({show:false,width:1280,height:720,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false}});await win.loadFile(out+'/index.html');
const opened=await win.webContents.executeJavaScript('window.probe.open()');assert.equal(opened.summary.version,'native-ui-view/2');assert.equal(opened.nodes.length,24);assert.equal(opened.nodes.find(n=>n.id==='row-000').text,'已提交');assert.equal(acks.length,1);cases.push({id:'real-preload-ui2-reset-delivery',status:'PASS',retained:opened.nodes.length});
await win.webContents.executeJavaScript('window.probe.resize()');assert.equal(acks.length,2);assert.equal(sent[1].baseSequence,sent[0].sequence);const warm=await win.webContents.executeJavaScript('window.probe.state()');assert(warm.work.spareNodes>0);assert(warm.work.created<=2*warm.work.nodes);cases.push({id:'real-preload-ui2-sequential-ack',status:'PASS'});
const rejected=await win.webContents.executeJavaScript('window.probe.reject()');assert.equal(rejected.code,'NATIVE_UI_DELIVERY_RETIRED');assert.equal(acks.length,2);assert.equal(await registry.executeNativeUi('runtime.ui.current'),null);const state=await win.webContents.executeJavaScript('window.probe.state()');assert(state.errors.some(e=>e.includes('CONTROLLED_UI2_CONSUMER_FAILURE')));assert.deepEqual(state.atomic,{sameMarkup:true,samePixels:true,prepared:2});assert.equal(state.work.nodes,0);assert.equal(state.work.spareNodes,0);assert.equal(state.work.glyphs.leases,0);assert(state.retired.length>24&&state.retired.every(c=>!c.connected&&c.width===0&&c.height===0));writeFileSync(out+'/paint-failure.json',JSON.stringify({warm: warm.work,atomic:state.atomic,closed:state.work,retired:state.retired,sent:sent.map(p=>({token:p.token,sequence:p.sequence})),acks},null,2));cases.push({id:'throwing-consumer-is-not-acknowledged-and-host-retires',status:'PASS'});
await win.webContents.executeJavaScript('window.probe.close()');
}catch(error){failure=String(error.stack??error);}finally{await registry.executeAsync('runtime.stop',{}).catch(()=>{});registry.dispose();await NativeSessionHost.shutdownIdleWorkers();win?.destroy();writeFileSync(out+'/electron-result.json',JSON.stringify({status:failure?'FAIL':'PASS',cases,failure,sent,acks,versions:process.versions},null,2));app.exit(failure?1:0);}});
`,
  },
});
const electron = createRequire(import.meta.url)("electron") as string;
hashes.add(electron);
for (const file of readdirSync(root, {
  recursive: true,
  withFileTypes: true,
}).filter((e) => e.isFile()))
  hashes.add(join(file.parentPath, file.name));
await runEngineGate(
  "N08",
  "engine-product-development/1",
  "ui2-paint-reuse-safety",
  "ACTUAL_ELECTRON_IPC_UI2_PROTOCOL_NOT_GAME_PAINT_QUALIFICATION",
  [
    {
      id: "real-electron-preload-ui2-reset-delta-and-failed-consumer",
      async run() {
        const started = Date.now();
        const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
        const child = spawn(electron, [main], {
          windowsHide: true,
          env,
          stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "",
          stderr = "";
        child.stdout.on("data", (data) => {
          stdout = (stdout + data).slice(-65536);
        });
        child.stderr.on("data", (data) => {
          stderr = (stderr + data).slice(-65536);
        });
        const timer = setTimeout(() => child.kill(), 60000);
        const exit = await new Promise<number | null>((yes, no) => {
          child.on("close", yes);
          child.on("error", no);
        }).finally(() => clearTimeout(timer));
        const log = join(out, "process.json");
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
        const receipt = join(out, "electron-result.json");
        assert(existsSync(receipt), JSON.stringify({exit,stdout,stderr}));
        files.push(receipt);
        if(existsSync(join(out,"paint-failure.json")))files.push(join(out,"paint-failure.json"));
        const result = JSON.parse(readFileSync(receipt, "utf8"));
        assert.equal(exit, 0, JSON.stringify(result));
        assert.equal(result.status, "PASS");
        assert.equal(result.cases.length, 3);
        assert(
          result.cases.every((c: { status: string }) => c.status === "PASS"),
        );
        return { receipt, actualCases: 3, versions: result.versions };
      },
    },
  ],
  [...hashes],
  () => files,
);
