import assert from 'node:assert/strict';
import { build } from 'esbuild';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const specPath = 'docs/testing/R10-STUDIO-AUDIO-SIGNAL-v1.json';
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
const lifecyclePath = 'docs/testing/R10-STUDIO-AUDIO-LIFECYCLE-v1.json';
const concurrencyPath = 'docs/testing/R10-STUDIO-AUDIO-CONCURRENCY-v1.json';
if (process.argv.includes('--concurrency')) {
  spec.concurrency = JSON.parse(readFileSync(concurrencyPath, 'utf8'));
  assert.equal(spec.repetitions, spec.concurrency.repetitions);
}
if (process.argv.includes('--lifecycle')) {
  spec.lifecycle = JSON.parse(readFileSync(lifecyclePath, 'utf8'));
  assert.equal(spec.repetitions, spec.lifecycle.repetitions);
}
const base = resolve('artifacts/r10-studio-audio-signal-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = resolve(spec.fixture.project);
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
assert.equal(hash(join(root, 'assets/tone.wav')), spec.fixture.wavSha256);
const paths = [
  ...(spec.lifecycle ? [lifecyclePath] : []),
  ...(spec.concurrency ? [concurrencyPath] : []),
  ...nativeRuntimeEvidenceSources(),
  specPath,
  'scripts/prepare-r10-studio-audio-signal.ts',
  'scripts/check-r10-studio-audio-signal.py',
  'scripts/r10/studio-audio-signal-renderer.ts',
  'scripts/r10/studio-audio-signal-worklet.js',
  'studio/electron/renderer/native-audio-output.ts',
  'studio/electron/native-audio-resource.ts',
  'target/debug/game-runtime.exe',
  'node_modules/electron/dist/electron.exe',
  join(root, 'assets/tone.wav'),
  join(root, 'scripts/runtime.json'),
  join(root, 'assets/voices.json'),
];
// Include every fixture input, not just the names used by the prior probe.
const { readdirSync, statSync } = await import('node:fs');
const fixtureFiles = readdirSync(root, { recursive: true })
  .map((path) => join(root, String(path)))
  .filter((path) => statSync(path).isFile());
const existingPaths = [...new Set([...paths, ...fixtureFiles])];
const inputs = Object.fromEntries(
  existingPaths.map((path) => [path, hash(path)]),
);
writeFileSync(join(out, 'inputs.json'), JSON.stringify(inputs, null, 2));
const session = await NativeProjectSession.open(
  root,
  resolve('target/debug/game-runtime.exe'),
  {
    render: true,
    componentObservation: 'presentation-components/3',
  },
);
const snapshots = [];
try {
  let previous = 0;
  for (const tick of spec.fixture.nativeSnapshotTicks) {
    await session.advance(Array.from({ length: tick - previous }, () => []));
    snapshots.push(session.audioSnapshot());
    previous = tick;
  }
} finally {
  await session.close();
}
writeFileSync(
  join(out, 'fixture.json'),
  JSON.stringify({ root, snapshots, spec }),
);
const imp = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(out, 'preload.ts'),
  `import {contextBridge,ipcRenderer} from 'electron';contextBridge.exposeInMainWorld('signalTest',{fixture:()=>ipcRenderer.invoke('fixture'),resource:(...args)=>ipcRenderer.invoke('resource',...args)});`,
);
writeFileSync(
  join(out, 'index.html'),
  '<!doctype html><html><body><script src="renderer.js"></script></body></html>',
);
copyFileSync(
  'scripts/r10/studio-audio-signal-worklet.js',
  join(out, 'signal-worklet.js'),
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
await build({
  entryPoints: ['scripts/r10/studio-audio-signal-renderer.ts'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  outfile: join(out, 'renderer.js'),
  logLevel: 'error',
});
writeFileSync(
  join(out, 'main.ts'),
  `
import {app,BrowserWindow,ipcMain} from 'electron';import fs from 'node:fs';
import {readNativeAudioResource} from ${imp('studio/electron/native-audio-resource.ts')};
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},fixture=JSON.parse(fs.readFileSync(out+'/fixture.json','utf8'));
app.setPath('userData',out+'/user-data');
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{let window;const results=[];
ipcMain.handle('fixture',()=>fixture);
ipcMain.handle('resource',async(_e,path,hash,projectRoot)=>{if(projectRoot!==root)throw Error('wrong project');return readNativeAudioResource(root,path,hash,()=>!!window&&!window.isDestroyed());});
try{for(let round=0;round<fixture.spec.repetitions;round++){
window=new BrowserWindow({show:false,webPreferences:{preload:out+'/preload.cjs',sandbox:true,contextIsolation:true,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});
await window.loadFile(out+'/index.html');let result;
for(let i=0;i<1500;i++){result=await window.webContents.executeJavaScript('window.signalResult');if(result)break;await new Promise(r=>setTimeout(r,20));}
if(!result)throw Error('renderer timeout');fs.writeFileSync(out+'/round-'+round+'.json',JSON.stringify(result));results.push({round,status:result.status});window.destroy();window=undefined;if(result.status!=='CAPTURED')throw Error(result.error);
}fs.writeFileSync(out+'/capture.json',JSON.stringify({status:'CAPTURED',versions:process.versions,results},null,2));app.exit(0);
}catch(e){window?.destroy();fs.writeFileSync(out+'/capture.json',JSON.stringify({status:'FAIL',error:String(e),results},null,2));app.exit(1);}});`,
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
for (const [path, expected] of Object.entries(inputs))
  assert.equal(hash(path), expected, path);
const generated = [
  'fixture.json',
  'main.cjs',
  'preload.cjs',
  'renderer.js',
  'signal-worklet.js',
  'index.html',
];
writeFileSync(
  join(out, 'generated.json'),
  JSON.stringify(
    Object.fromEntries(
      generated.map((name) => [join(out, name), hash(join(out, name))]),
    ),
    null,
    2,
  ),
);
console.log(JSON.stringify({ out }));
