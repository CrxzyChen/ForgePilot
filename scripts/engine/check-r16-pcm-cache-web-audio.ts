import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import type { NativeOpenCommand } from '../../studio/contracts/compiled-project.ts';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import { compileNativeAudioV2 } from '../../studio/compiler/native-audio-v2.ts';
import { NativeWorldProjection } from '../../studio/presentation/native-world-projection.ts';
import { NativeAudioProjectionV2 } from '../../studio/presentation/native-audio-projection-v2.ts';
import { readNativeAudioResource } from '../../studio/electron/native-audio-resource.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-pcm-cache-web-audio');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const fixture = createUiAudioTargetFixture(join(out, 'fixture'));
const objects = fixture.scene.objects as SceneObjectDocument[];
const components = objects.flatMap((o) =>
  o.components.map(
    (c) =>
      [
        { object: o.id, component: c.id },
        { component_type: c.type, enabled: c.enabled, value: c.data },
      ] as NativeOpenCommand['components'][number],
  ),
);
const resources = fixture.resources as RuntimeAssetReference[];
const controls = compileNativeAudioV2(
  fixture.audio,
  components,
  resources,
  (path) => readFileSync(join(fixture.root, path)),
);
const world = new NativeWorldProjection({
  tick: 0,
  objects: objects.map((o) => o.id),
  components,
});
const payload = structuredClone(
  new NativeAudioProjectionV2(world, controls, resources).payload,
);
for (const voice of payload.voices) voice.state!.playing = true;
const loaded: Record<string, unknown> = {};
for (const resource of payload.resources) {
  const data = await readNativeAudioResource(
    fixture.root,
    resource.projectPath,
    resource.derivedHash ?? resource.sourceHash,
    () => true,
  );
  loaded[resource.id] = {
    metadata: data.metadata,
    bytes: Buffer.from(data.bytes).toString('base64'),
  };
}
const imp = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
const generated: string[] = [];
function write(name: string, text: string) {
  const path = join(out, name);
  writeFileSync(path, text);
  generated.push(path);
  return path;
}
write('fixture.json', JSON.stringify({ payload, loaded }));
const renderer = write(
  'renderer.ts',
  `
import {NativeStudioAudioOutputV2} from ${imp('studio/electron/renderer/native-audio-output-v2.ts')};
import {NativeAudioDeviceController} from ${imp('studio/electron/renderer/native-audio-device-controller.ts')};
import {NativeAudioPcmCache} from ${imp('studio/electron/renderer/native-audio-pcm-cache.ts')};
import {webAudioBackendV2,decodeWebAudioV2} from ${imp('studio/electron/renderer/native-audio-web-device-v2.ts')};
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const wait=async test=>{for(let i=0;i<500;i++){if(test())return;await new Promise(r=>setTimeout(r,10));}throw Error('output timeout');};
(async()=>{
let output,control;
const diagnostics=[],starts=[],contexts=[];
try {
const {payload,loaded}=await window.test.fixture();
const cache=new NativeAudioPcmCache(decodeWebAudioV2);cache.selectProject('project:web');
const makeOutput=()=>new NativeStudioAudioOutputV2(async resource=>{const raw=loaded[resource.id];return {...raw,bytes:Uint8Array.from(atob(raw.bytes),c=>c.charCodeAt(0))};},cache.forProject('project:web'),d=>diagnostics.push(d));output=makeOutput();
const native=webAudioBackendV2();
const backend={inventory:()=>native.inventory(),create:(endpoint,lost)=>{
const device=native.create(endpoint,lost);const record={retired:false,starts:0};contexts.push(record);
return {activate:()=>device.activate(),async close(){await device.close();record.retired=true;},start(id,pcm,seconds,loop,gain){record.starts++;starts.push({id,rate:pcm.sampleRate,channels:pcm.numberOfChannels,frames:pcm.length,seconds,loop,gain});return device.start(id,pcm,seconds,loop,gain);}};
}};
control=new NativeAudioDeviceController('host:web-device',output,backend);
const request=operation=>control.request({protocol:'native-audio-device/1',requestId:'request:web',hostSession:control.snapshot().hostSession,inventoryRevision:control.snapshot().inventoryRevision,operation});
const inventory=await request({op:'inventory'});assert(!inventory.error,'inventory rejected');
const selected=inventory.devices.find(d=>d.isDefault&&d.available);assert(selected,'no concrete default endpoint available');
const snapshot={session:'session:web',revision:'revision:web',tick:0,payload};
output.update(snapshot,'running');
const ready=await request({op:'select',device:selected.id});assert(ready.status==='ready'&&!ready.error,'activation: '+JSON.stringify(ready));
await wait(()=>output.work.activeVoices===32||diagnostics.length);assert(!diagnostics.length,JSON.stringify(diagnostics));
assert(output.work.decodes===4&&output.work.loads===4,'shared PCM');assert(starts.length===32,'32 voices');
assert(starts.every(s=>Number.isFinite(s.gain)&&s.seconds===0),'initial phase');
await new Promise(r=>setTimeout(r,100));output.update(snapshot,'paused');assert(output.work.activeVoices===0,'pause');
const paused=await request({op:'recover',device:selected.id});assert(paused.generation===2&&!paused.error,'paused recovery');
assert(contexts[0].retired&&contexts[1].starts===0,'retire before recovery/no paused playback');
snapshot.tick=120;output.update(snapshot,'running');await wait(()=>output.work.activeVoices===32);
assert(output.work.decodes===4,'recovery PCM reuse');
const recovered=await request({op:'recover',device:selected.id});assert(recovered.generation===3&&!recovered.error,'playing recovery');
assert(contexts[1].retired&&contexts[2].starts===32,'active recovery exactly once');
const expected=payload.source.clips;
for(const start of starts.slice(-32)){const voice=payload.voices.find(v=>v.id===start.id).state;const clip=expected.find(c=>c.id===voice.clipId);assert(Math.abs(start.seconds-((120*clip.sample_rate)%(clip.frames*60))/(60*clip.sample_rate))<1e-9,'current committed phase');}
const work=output.work;const closed=await request({op:'close'});assert(closed.status==='closed'&&!closed.error,'close acknowledgement');
assert(contexts.every(c=>c.retired),'all contexts retired');assert(output.work.activeVoices===0&&output.work.residentBytes===0,'owners retired');
const coldCache=cache.work;assert(coldCache.nativeDecodes===4&&coldCache.entries===4,'cold cache');
output=makeOutput();control=new NativeAudioDeviceController('host:warm-cache',output,backend);
const warmInventory=await request({op:'inventory'});assert(!warmInventory.error,'warm inventory rejected');const warmSelected=warmInventory.devices.find(d=>d.isDefault&&d.available);
output.update({...snapshot,session:'session:warm-cache',tick:0},'running');
const warmReady=await request({op:'select',device:warmSelected.id});assert(warmReady.status==='ready'&&!warmReady.error,'warm activation');
await wait(()=>output.work.activeVoices===32||diagnostics.length);assert(!diagnostics.length,JSON.stringify(diagnostics));
assert(output.work.loads===4&&output.work.decodes===4,'warm source requests still validated');
const warmCache=cache.work;assert(warmCache.nativeDecodes===4&&warmCache.hits===4&&warmCache.hashVerifications===8,'warm PCM reuse');
assert(starts.length===128&&contexts.length===4,'fresh playback cursors/context');
const warmClosed=await request({op:'close'});assert(warmClosed.status==='closed'&&!warmClosed.error,'warm close');
assert(contexts.every(c=>c.retired)&&output.work.activeVoices===0&&output.work.residentBytes===0,'all scene/device owners retired');
assert(cache.work.entries===4&&cache.work.residentBytes<=8388608,'bounded renderer warm owner');
cache.selectProject('project:other');assert(cache.work.entries===0&&cache.work.residentBytes===0,'project invalidation');
window.result={status:'PASS',coldCache,warmCache,warmClosed,inventory,selected:selected.id,work,closed,starts,contexts,diagnostics,chromium:navigator.userAgent,actualWebAudio:true,endpointLoopback:false,audibleQualified:false,publicProject:false,distinctDeviceSwitch:false};
}catch(error){if(output)await output.dispose().catch(()=>{});window.result={status:'FAIL',error:String(error),snapshot:control?.snapshot(),diagnostics,starts,contexts};}
})();`,
);
const bundled = await build({
  entryPoints: [renderer],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  outfile: join(out, 'renderer.js'),
  metafile: true,
});
generated.push(join(out, 'renderer.js'));
write(
  'index.html',
  '<!doctype html><html><body><script src="renderer.js"></script></body></html>',
);
write(
  'preload.cjs',
  "const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('test',{fixture:()=>ipcRenderer.invoke('test:fixture')});",
);
const main = write(
  'main.cjs',
  `
const {app,BrowserWindow,ipcMain,session}=require('electron');const fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});
app.whenReady().then(async()=>{
session.defaultSession.setPermissionRequestHandler((_w,_p,done)=>done(false));
ipcMain.handle('test:fixture',()=>JSON.parse(fs.readFileSync(${JSON.stringify(join(out, 'fixture.json'))},'utf8')));
const w=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(join(out, 'preload.cjs'))},sandbox:true,contextIsolation:true,autoplayPolicy:'no-user-gesture-required'}});
let result;try{await w.loadFile(${JSON.stringify(join(out, 'index.html'))});for(let i=0;i<1500;i++){result=await w.webContents.executeJavaScript('window.result');if(result)break;await new Promise(r=>setTimeout(r,20));}if(!result)throw Error('renderer timeout');}catch(e){result={status:'FAIL',error:String(e)};}
fs.writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify({...result,electron:process.versions.electron},null,2));w.destroy();app.exit(result.status==='PASS'?0:1);
});`,
);
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'pcm-cache-web-audio',
  'ACTUAL_WEB_AUDIO_NO_LOOPBACK_NOT_PUBLIC',
  [
    {
      id: '32-voices-cold-warm-reopen-pause-recover-phase-retirement',
      async run() {
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        const child = spawn(
          resolve('node_modules/electron/dist/electron.exe'),
          [main],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env },
        );
        let stdout = '',
          stderr = '';
        child.stdout.on('data', (bytes) => {
          stdout += bytes;
        });
        child.stderr.on('data', (bytes) => {
          stderr += bytes;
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
        const resultPath = join(out, 'result.json');
        assert(
          existsSync(resultPath),
          `Electron produced no result: ${stderr}`,
        );
        generated.push(resultPath);
        const result = JSON.parse(readFileSync(resultPath, 'utf8'));
        assert.equal(code, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        return {
          result: resultPath,
          voices: 32,
          recoveries: 2,
          actualWebAudio: true,
          audibleQualified: false,
          publicProject: false,
        };
      },
    },
  ],
  [
    process.argv[1]!,
    ...Object.keys(bundled.metafile!.inputs),
    ...fixture.files,
    ...generated,
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'docs/testing/R16-PCM-WARM-CACHE-ADOPTION.json',
  ],
  () => generated,
);
