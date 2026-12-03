import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const base = resolve('artifacts/r10-studio-audio-electron-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = resolve(
  'artifacts/r10-native-audio-window-v1/run-KyZwPN/empty-2d',
);
const session = await NativeProjectSession.open(
  root,
  resolve('target/debug/game-runtime.exe'),
  { render: true, componentObservation: 'presentation-components/3' },
);
const snapshots = [];
try {
  await session.advance([[]]);
  snapshots.push(session.audioSnapshot());
  await session.advance([[], [], [], []]);
  snapshots.push(session.audioSnapshot());
  await session.advance([[], [], [], [], [], []]);
  snapshots.push(session.audioSnapshot());
} finally {
  await session.close();
}
writeFileSync(join(out, 'snapshots.json'), JSON.stringify(snapshots));
const imp = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(out, 'preload.ts'),
  `import ${imp('studio/electron/preload.ts')};import {contextBridge,ipcRenderer} from 'electron';contextBridge.exposeInMainWorld('audioTest',{fixture:()=>ipcRenderer.invoke('audio-test-fixture')});`,
);
await build({
  entryPoints: [join(out, 'preload.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outfile: join(out, 'preload.cjs'),
  logLevel: 'error',
});
writeFileSync(
  join(out, 'renderer.ts'),
  `
import {NativeStudioAudioOutput,webAudioDevice} from ${imp('studio/electron/renderer/native-audio-output.ts')};
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const wait=async test=>{for(let i=0;i<1000;i++){if(test())return;await new Promise(r=>setTimeout(r,10));}throw Error('audio timeout');};
(async()=>{let output;try{const {root,snapshots}=await window.audioTest.fixture();const errors=[],starts=[];const device=webAudioDevice();
const wrapped={get running(){return device.running;},resume:()=>device.resume(),decode:(bytes,rate)=>device.decode(bytes,rate),close:()=>device.close(),start:(pcm,seconds,loop,gain)=>{starts.push({seconds,loop,gain,frames:pcm.length,rate:pcm.sampleRate,peak:Math.max(...pcm.getChannelData(0))});return device.start(pcm,seconds,loop,gain);}};
output=new NativeStudioAudioOutput(async resource=>{const result=await window.aiGameStudio.workspace.nativeAudioResource(resource.projectPath,resource.sourceHash,root);if(!result.ok)throw Error(result.error.message);return result.value;},wrapped,error=>errors.push(error));
output.update(snapshots[0],'running');await wait(()=>starts.length===1||errors.length);assert(!errors.length,errors.join(';'));assert(device.running,'device not running');assert(starts[0].peak>0.1,'fixture signal missing');assert(starts[0].gain===0.01,'low gain missing');
await new Promise(r=>setTimeout(r,150));output.update(snapshots[0],'paused');assert(output.work.activeVoices===0,'global pause');output.update(snapshots[0],'running');await wait(()=>starts.length===2);
output.update(snapshots[1],'running');assert(output.work.activeVoices===0,'guest pause');output.update(snapshots[2],'running');await wait(()=>starts.length===3);assert(output.work.loads===1&&output.work.decodes===1,'PCM not reused');
output.update(undefined,'stopped');assert(output.work.activeVoices===0&&output.work.residentBytes===0,'stop retained state');const work=output.work;output.dispose();window.result={status:'PASS',work,starts,errors,productionPreload:true,hardwareSignalCaptured:false,listeningQualified:false};}
catch(e){output?.dispose();window.result={status:'FAIL',error:String(e)};}})();`,
);
await build({
  entryPoints: [join(out, 'renderer.ts')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  outfile: join(out, 'renderer.js'),
  logLevel: 'error',
});
writeFileSync(
  join(out, 'index.html'),
  '<!doctype html><html><body><script src="renderer.js"></script></body></html>',
);
writeFileSync(
  join(out, 'main.ts'),
  `
import {app,BrowserWindow,ipcMain} from 'electron';import fs from 'node:fs';
import {readNativeAudioResource} from ${imp('studio/electron/native-audio-resource.ts')};import {IPC_CHANNELS} from ${imp('studio/electron/contracts.ts')};
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});
app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(join(out, 'preload.cjs'))},sandbox:true,contextIsolation:true,autoplayPolicy:'no-user-gesture-required'}});
ipcMain.handle('audio-test-fixture',()=>({root:${JSON.stringify(root)},snapshots:JSON.parse(fs.readFileSync(${JSON.stringify(join(out, 'snapshots.json'))},'utf8'))}));
ipcMain.handle(IPC_CHANNELS.workspaceNativeAudioResource,async(_e,path,hash,projectRoot)=>{try{if(projectRoot!==${JSON.stringify(root)})throw Error('wrong project');return {ok:true,value:await readNativeAudioResource(projectRoot,path,hash,()=>!w.isDestroyed())};}catch(e){return {ok:false,error:{message:String(e)}};}});
let result;try{await w.loadFile(${JSON.stringify(join(out, 'index.html'))});for(let i=0;i<2000;i++){result=await w.webContents.executeJavaScript('window.result');if(result)break;await new Promise(r=>setTimeout(r,10));}if(!result)throw Error('renderer timeout');}catch(e){result={status:'FAIL',error:String(e)};}
fs.writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify(result,null,2));w.destroy();app.exit(result.status==='PASS'?0:1);});`,
);
await build({
  entryPoints: [join(out, 'main.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outfile: join(out, 'main.cjs'),
  logLevel: 'error',
});
const paths = [
  'scripts/prepare-r10-studio-audio-electron.ts',
  'studio/electron/renderer/native-audio-output.ts',
  'studio/electron/native-audio-resource.ts',
  'studio/electron/preload.ts',
  'studio/electron/contracts.ts',
  join(root, 'assets/tone.wav'),
  join(out, 'snapshots.json'),
  join(out, 'main.cjs'),
  join(out, 'preload.cjs'),
  join(out, 'renderer.js'),
];
writeFileSync(
  join(out, 'inputs.json'),
  JSON.stringify(
    Object.fromEntries(
      paths.map((path) => [
        path,
        createHash('sha256').update(readFileSync(path)).digest('hex'),
      ]),
    ),
    null,
    2,
  ),
);
console.log(JSON.stringify({ out }));
