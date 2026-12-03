import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate } from './evidence.ts';
const dpi = Number(process.argv[2] ?? 1);
assert([1, 1.5, 2].includes(dpi));
const base = resolve('artifacts/engine-functional/r16-studio-audio-ui');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  files: string[] = [];
const write = (name: string, value: string) => {
  const path = join(out, name);
  writeFileSync(path, value);
  files.push(path);
  return path;
};
const imp = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
const fixture = resolve('fixtures/engine/runtime/audio2-player-reference.json');
const renderer = write(
  'renderer.tsx',
  `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useNativeStudioAudio} from ${imp('studio/electron/renderer/use-native-studio-audio.ts')};
import {StudioAudioControl} from ${imp('studio/electron/renderer/StudioAudioControl.tsx')};
import {nativeStudioAudio} from ${imp('studio/electron/renderer/native-studio-audio.ts')};
import {createWorkbenchRuntimeStore} from ${imp('studio/electron/renderer/workbench-runtime-store.ts')};
import ${imp('studio/electron/renderer/styles.css')};
const contexts=[],events=[],errors=[];
let starts=0,stops=0,decodes=0,tick=0,root='project:one';
const NativeContext=window.AudioContext;
window.AudioContext=class extends NativeContext {
 constructor(...args){super(...args);contexts.push(this);events.push('create:'+contexts.length);}
 async close(){events.push('close-begin:'+contexts.indexOf(this));await super.close();events.push('closed:'+contexts.indexOf(this));}
 createBufferSource(){const source=super.createBufferSource();const start=source.start.bind(source),stop=source.stop.bind(source);
 source.start=(...args)=>{starts++;return start(...args);};source.stop=(...args)=>{stops++;return stop(...args);};return source;}
};
const decode=OfflineAudioContext.prototype.decodeAudioData;
OfflineAudioContext.prototype.decodeAudioData=function(...args){decodes++;return decode.apply(this,args);};
const fixture=await window.test.fixture();
const payload=structuredClone(fixture.initial);for(const voice of payload.voices)voice.state.playing=true;
window.aiGameStudio={workspace:{nativeAudioResource:async(path,hash,project)=>{
 const resource=fixture.resources.find(r=>r.projectPath===path);if(!resource||resource.sourceHash!==hash)throw Error('fixture resource mismatch');
 const clip=fixture.source.clips.find(c=>c.sha256===hash);return {ok:true,value:{bytes:Uint8Array.from(atob(fixture.waves[path]),c=>c.charCodeAt(0)),metadata:{sampleRate:clip.sample_rate,channels:clip.channels,frames:clip.frames,decodedBytes:clip.decodedBytes}}};
}}};
let update;
function App(){const [source,setSource]=useState(()=>({root,store:createWorkbenchRuntimeStore({status:'stopped',nativeAudioSnapshot:undefined})}));
update=(status,newProject)=>{if(newProject){root=newProject;tick=0;}if(status==='paused')tick=120;const runtime={status,nativeAudioSnapshot:{session:'session:'+root,revision:'revision:one',tick,payload}};
if(newProject)setSource({root,store:createWorkbenchRuntimeStore(runtime)});else source.store.publish(runtime);};
useNativeStudioAudio(source.root,source.store,[],message=>errors.push(message));
return <main className="ide-shell-v2"><header className="studio-titlebar workbench-titlebar"><span>AI Game Studio · 音频设备接线验证</span><div className="titlebar-run"><button title="运行">▶</button><StudioAudioControl/></div></header><div style={{padding:24,color:'var(--muted)',fontSize:12}}>R16 · 实际音频 Hook 与设备控件 · 注入中立音频发布</div></main>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);
window.gate={update:(status,project)=>update(status,project),loss:()=>contexts.at(-1).suspend(),
inspect:()=>({state:nativeStudioAudio.getSnapshot(),starts,stops,decodes,contexts:contexts.map(c=>({state:c.state,rate:c.sampleRate})),events,errors,dpr:devicePixelRatio}),
geometry:()=>{const p=document.querySelector('.studio-audio-panel'),t=document.querySelector('.studio-audio-trigger');const r=p?.getBoundingClientRect();return {panel:r&&{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom},viewport:{width:innerWidth,height:innerHeight},background:p&&getComputedStyle(p).backgroundColor,triggerColor:getComputedStyle(t).color,focus:document.activeElement?.getAttribute('aria-label'),text:p?.textContent};}};
`,
);
// Top-level fixture loading stays in the isolated renderer module.
const bundled = await build({
  entryPoints: [renderer],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outfile: join(out, 'renderer.js'),
  metafile: true,
  jsx: 'automatic',
});
files.push(join(out, 'renderer.js'), join(out, 'renderer.css'));
write(
  'index.html',
  '<!doctype html><html><head><meta charset="UTF-8"><link rel="stylesheet" href="renderer.css"></head><body><div id="root"></div><script type="module" src="renderer.js"></script></body></html>',
);
write(
  'preload.cjs',
  "const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('test',{fixture:()=>ipcRenderer.invoke('fixture')});",
);
const main = write(
  'main.cjs',
  `
const {app,BrowserWindow,ipcMain,session}=require('electron');const fs=require('node:fs'),assert=require('node:assert/strict');
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor',String(${dpi}));
app.whenReady().then(async()=>{
session.defaultSession.setPermissionRequestHandler((_w,_p,done)=>done(false));
ipcMain.handle('fixture',()=>JSON.parse(fs.readFileSync(${JSON.stringify(fixture)},'utf8')));
const w=new BrowserWindow({width:1050,height:600,show:false,webPreferences:{preload:${JSON.stringify(join(out, 'preload.cjs'))},sandbox:true,contextIsolation:true,autoplayPolicy:'no-user-gesture-required'}});
const js=code=>w.webContents.executeJavaScript(code);const records=[];
const wait=async code=>{for(let i=0;i<500;i++){if(await js(code))return;await new Promise(r=>setTimeout(r,10));}throw Error('timeout: '+code);};
const inspect=async()=>js('window.gate.inspect()');
const click=async selector=>{const box=await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e)throw Error("missing element");const b=e.getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)};})()');w.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...box});w.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...box});};
let result;try{
await w.loadFile(${JSON.stringify(join(out, 'index.html'))});await wait('!!window.gate');
await js('window.gate.update("running")');await wait('window.gate.inspect().state.device?.status==="ready" && window.gate.inspect().starts===32');
let s=await inspect();assert.equal(s.decodes,4);assert.equal(s.contexts.length,1);assert.equal(s.dpr,${dpi});assert.equal(s.errors.length,0);assert.equal(s.state.delivery.accepted,32);assert.equal(s.state.delivery.started,32);assert.equal(s.state.delivery.acknowledged,32);assert(s.state.deliveryReceipts.every(r=>r.status==='device-started'));records.push({id:'actual-hook-default-32-voices-4-decodes',state:s});
await click('.studio-audio-trigger');await wait('!!document.querySelector(".studio-audio-panel")');
const geometry=await js('window.gate.geometry()');assert.equal(geometry.background,'rgb(17, 23, 33)');assert(geometry.panel.x>=0&&geometry.panel.right<=geometry.viewport.width&&geometry.panel.bottom<=geometry.viewport.height);assert(geometry.text.includes('输出已就绪'));
fs.writeFileSync(${JSON.stringify(join(out, 'ready.png'))},(await w.webContents.capturePage()).toPNG());records.push({id:'tokens-and-popover-geometry',geometry});
w.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});w.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});await wait('document.activeElement?.tagName==="SELECT"');
w.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});w.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await wait('!document.querySelector(".studio-audio-panel")');assert.equal((await js('window.gate.geometry()')).focus,'音频输出');records.push({id:'keyboard-tab-escape-focus',status:'PASS'});
await js('window.gate.update("paused")');await wait('window.gate.inspect().stops===32');await js('window.gate.loss()');await wait('window.gate.inspect().state.device.status==="unavailable"');
await click('.studio-audio-trigger');await wait('document.querySelector(".studio-audio-panel")?.textContent.includes("恢复输出")');
await click('.studio-audio-actions button:last-child');await wait('window.gate.inspect().state.device.status==="ready"&&window.gate.inspect().contexts.length===2');s=await inspect();assert.equal(s.starts,32);assert.equal(s.contexts[0].state,'closed');assert.equal(s.state.device.generation,2);records.push({id:'paused-loss-visible-explicit-ui-recovery',state:s});
await js('window.gate.update("running")');await wait('window.gate.inspect().starts===64');s=await inspect();assert.equal(s.decodes,4);
await js('window.gate.update("running","project:two")');await wait('window.gate.inspect().starts===96&&window.gate.inspect().contexts.length===3');s=await inspect();assert.equal(s.contexts[1].state,'closed');assert(s.events.indexOf('closed:1')<s.events.indexOf('create:3'));assert.equal(s.decodes,8);records.push({id:'project-root-acknowledged-device-handoff',state:s});
await click('.studio-audio-actions button:first-child');await wait('window.gate.inspect().state.activeOperations===0');assert.equal((await inspect()).contexts.length,3);
await js('window.gate.update("stopped")');await wait('window.gate.inspect().state.phase==="inactive"');s=await inspect();assert(s.contexts.every(c=>c.state==='closed'));assert.equal(s.starts,s.stops);assert.equal(s.errors.length,0);assert.equal(s.state.delivery.accepted,64);assert.equal(s.state.delivery.started,64);assert.equal(s.state.delivery.pending,0);assert.equal(s.state.delivery.retained,0);assert.equal(s.state.delivery.acknowledged,64);assert.equal(s.state.deliveryHistoryTruncated,0);records.push({id:'stop-all-contexts-retired',state:s});
result={status:'PASS',records,dpi:${dpi},injectedPublication:true,actualHook:true,actualWebAudio:true,fullWorkbench:false,physicalLoopback:false,distinctEndpointSwitch:false};
}catch(error){result={status:'FAIL',error:String(error),records,state:await inspect().catch(()=>null)};}
fs.writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify({...result,electron:process.versions.electron},null,2));w.destroy();app.exit(result.status==='PASS'?0:1);
});`,
);
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  `studio-audio-ui-dpi-${dpi}`,
  'ACTUAL_HOOK_TOOLBAR_WEB_AUDIO_INJECTED_PUBLICATION',
  [
    {
      id: 'hook-toolbar-keyboard-pause-loss-recovery-project-retirement',
      async run() {
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        const child = spawn(
          resolve('node_modules/electron/dist/electron.exe'),
          [main],
          { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let stdout = '',
          stderr = '';
        child.stdout.on('data', (d) => {
          stdout += d;
        });
        child.stderr.on('data', (d) => {
          stderr += d;
        });
        const timer = setTimeout(() => child.kill(), 45000);
        const code = await new Promise<number | null>((yes, no) => {
          child.once('error', no);
          child.once('exit', yes);
        }).finally(() => clearTimeout(timer));
        write(
          'process.json',
          JSON.stringify({ code, stdout, stderr }, null, 2),
        );
        const report = join(out, 'result.json');
        files.push(report);
        const result = JSON.parse(readFileSync(report, 'utf8'));
        assert.equal(code, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.records.length, 6);
        files.push(join(out, 'ready.png'));
        return {
          report,
          assertions: result.records.length,
          dpi,
          physicalLoopback: false,
          publicProject: false,
        };
      },
    },
  ],
  [
    process.argv[1]!,
    fixture,
    'docs/design/R16-STUDIO-AUDIO-HOST-CONTRACT.json',
    ...Object.keys(bundled.metafile!.inputs),
    ...files,
  ],
  () => files,
);
