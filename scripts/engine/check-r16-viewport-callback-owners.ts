import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { hashFile, runEngineGate } from './evidence.ts';
const baseline = process.argv.includes('--baseline');
const base = resolve('artifacts/engine-functional/r16-viewport-callback-owners');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
// Reconstruct the exact first candidate, before callback lifetime isolation.
const prior = resolve('artifacts/engine-functional/r16-viewport-frame-source/run-zgbe6M');
const manifest = JSON.parse(readFileSync(join(prior, 'counter-manifest.json'), 'utf8'));
const frozen = join(base, 'original-global-receiver.tsx');
const old = readFileSync(join(prior, 'viewport-observer-source.tsx'), 'utf8').replace(manifest.counter, '');
writeFileSync(frozen, old); assert.equal(hashFile(frozen), manifest.originalSha256);
const source = baseline ? old : readFileSync('studio/electron/renderer/EngineViewport.tsx', 'utf8');
const marker = "}: Omit<Props, 'snapshot'> & { frameSource: ViewportFrameSource }) {";
assert.equal(source.split(marker).length, 2);
// Observe the actual wrapper's child props. This test deliberately replaces the
// drawing child; ordinary full-component and Workbench gates test that child.
const wrapper = source.slice(0, source.indexOf(marker) + marker.length) +
  '\nReflect.set(globalThis,"receivers",{onInput,onPick,onRefreshResources,onTransformDelta,onTransformPreview,nativeUi});return null;});\n';
const observed = join(out, 'observed-wrapper.tsx'); writeFileSync(observed, wrapper);
const probe = join(out, 'probe.tsx');
writeFileSync(probe, `import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {EngineViewport} from ${JSON.stringify(resolve('studio/electron/renderer/EngineViewport.tsx'))};
const root=createRoot(document.getElementById('root'));const events=[];
const payload=Object.freeze({});let projectRoot='project:a',sessionId='session:a',generation=1,nativeProject='project:a',nativeIdentity='ui:a';
const check=(ok,message)=>{if(!ok)throw Error(message)};
function render(tick,enabled=true){const record=kind=>()=>{events.push({kind,tick});return kind==='delta'?Promise.resolve(tick):undefined};flushSync(()=>root.render(<EngineViewport
  snapshot={{protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId,generation,sequence:tick,tick,payload}}
  mode="game" projectRoot={projectRoot} nativeUi={enabled?{projectRoot:nativeProject,identity:nativeIdentity,onError:record('error')}:undefined}
  onInput={enabled?record('input'):undefined} onPick={enabled?record('pick'):undefined} onRefreshResources={enabled?record('refresh'):undefined}
  onTransformDelta={enabled?record('delta'):undefined} onTransformPreview={enabled?record('preview'):undefined}/>));return globalThis.receivers;}
const names=['onInput','onPick','onRefreshResources','onTransformDelta','onTransformPreview'];
async function call(r,tick){const start=events.length;r.onInput({action:'a',value:0,source:'keyboard'});r.onPick(null,false);r.onRefreshResources();check(await r.onTransformDelta('o',{x:0,y:0})===tick,'Promise return preserved');r.onTransformPreview('o',null);r.nativeUi.onError('retired');check(events.slice(start).length===6&&events.slice(start).every(e=>e.tick===tick),'Retired callbacks crossed owners: '+JSON.stringify(events.slice(start)));}
globalThis.probe=async()=>{const first=render(0),same=render(1);for(const name of names)check(first[name]===same[name],'Stable callback '+name);check(first.nativeUi===same.nativeUi,'Stable native UI config');await call(first,1);
 const changes=[()=>projectRoot='project:b',()=>sessionId='session:b',()=>generation=2,()=>nativeProject='project:b',()=>nativeIdentity='ui:b'];let previous=same;const retired=[];
 for(let i=0;i<changes.length;i++){changes[i]();const current=render(i+2);await call(previous,i+1);for(const name of names)check(previous[name]!==current[name],'New owner '+name);await call(current,i+2);retired.push([previous,i+1]);previous=current;}
 const disabled=render(7,false);for(const name of names)check(disabled[name]===undefined,'Optional callback presence '+name);check(disabled.nativeUi===undefined,'Optional UI presence');
 flushSync(()=>root.unmount());for(const [r,tick] of retired)await call(r,tick);await call(previous,6);
 return {status:'PASS',ownerChanges:5,callbackKinds:6,events:events.length,optionalPresence:true,promiseReturn:true,retiredCallbacksAfterUnmount:true};};`);
const bundle = await build({ entryPoints: [probe], outfile: join(out, 'renderer.js'), bundle: true,
  platform: 'browser', format: 'esm', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, metafile: true,
  plugins: [{ name: 'observe-real-wrapper', setup(api) {
    api.onLoad({ filter: /[\\/]EngineViewport\.tsx$/ }, () => ({ contents: wrapper, loader: 'tsx', resolveDir: resolve('studio/electron/renderer') }));
  } }], logLevel: 'silent' });
const html = join(out, 'index.html'), main = join(out, 'main.cjs'), receipt = join(out, 'result.json');
writeFileSync(html, '<div id="root"></div><script type="module" src="renderer.js"></script>');
writeFileSync(main, `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});let r;try{await w.loadFile(${JSON.stringify(html)});r=await w.webContents.executeJavaScript('globalThis.probe()')}catch(e){r={status:'FAIL',error:String(e.stack??e)}}fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify(r));w.destroy();app.exit(r.status==='PASS'?0:1)});`);
const electron = createRequire(import.meta.url)('electron') as string;
await runEngineGate('R16', 'r16-game-ui-audio/1', 'viewport-callback-owners', baseline ? 'BASELINE' : 'ACTUAL_WRAPPER_CALLBACK_LIFETIMES_DRAW_CHILD_REPLACED', [
  { id: 'latest-same-owner-and-retired-project-session-generation-native-ui-callbacks', run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const run = spawnSync(electron, [main], { env, windowsHide: true, encoding: 'utf8', timeout: 30000 });
    writeFileSync(join(out, 'process.json'), JSON.stringify({ status: run.status, stdout: run.stdout, stderr: run.stderr }));
    const r = JSON.parse(readFileSync(receipt, 'utf8')); assert.equal(r.status, 'PASS', JSON.stringify(r)); assert.equal(run.status, 0); return r;
  } },
], ['scripts/engine/check-r16-viewport-callback-owners.ts', frozen, electron,
  ...Object.keys(bundle.metafile!.inputs)], () => [observed, probe, html, main, receipt, join(out, 'renderer.js'), join(out, 'process.json')]);
