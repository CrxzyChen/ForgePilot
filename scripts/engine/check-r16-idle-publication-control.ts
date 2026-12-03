import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { mikktspaceBundlePlugin } from '../mikktspace-bundle-plugin.mjs';
import { candidateSource } from './r16-idle-publication-candidate.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2]!;
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS');
assert.deepEqual(source.changedInputs, []);
for (const [path, hash] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(path), hash, path);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-idle-publication-control');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'), appRoot = join(out, 'app');
mkdirSync(join(appRoot, 'dist'), { recursive: true });
cpSync(join(prior, 'project'), root, { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(appRoot, name), 'junction');
mkdirSync(join(appRoot, 'dist/electron'), { recursive: true });
for (const item of readdirSync(join(prior, 'app/dist/electron'), { withFileTypes: true })) {
  if (item.name === 'renderer') continue;
  const from=join(prior, 'app/dist/electron', item.name),to=join(appRoot, 'dist/electron', item.name);
  if(item.isDirectory())symlinkSync(from,to,'junction');else cpSync(from,to);
}
const modulePath=resolve('studio/electron/renderer/features/asset-jobs/asset-jobs-session.ts');
const candidate=candidateSource(readFileSync(modulePath,'utf8'));
writeFileSync(join(out,'candidate-asset-jobs-session.ts'),candidate.source);
writeFileSync(join(out,'module-specialization.json'),JSON.stringify({modulePath,originalSha256:hashFile(modulePath),...candidate,productChanged:false},null,2));
let substituted=0;
await build({configFile:false,logLevel:'error',root:resolve('studio/electron/renderer'),base:'./',
 plugins:[mikktspaceBundlePlugin(),react(),{name:'idle-publication-control',load(id){if(resolve(id)===modulePath){substituted++;return candidate.source;}}}],
 worker:{plugins:()=>[mikktspaceBundlePlugin()]},
 build:{outDir:join(appRoot,'dist/electron/renderer'),emptyOutDir:true,target:'chrome142',sourcemap:true}});
assert.equal(substituted,1);
cpSync(join(prior,'app/dist/electron/renderer/brand'),join(appRoot,'dist/electron/renderer/brand'),{recursive:true});

let probe = readFileSync(join(prior, 'probe.mjs'), 'utf8');
const original = probe, edits: Array<{ before: string; after: string }> = [];
function change(before: string, after: string) {
  assert.equal(probe.split(before).length, 2, before);
  edits.push({ before, after }); probe = probe.replace(before, () => after);
}
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'project')), JSON.stringify(root));
change(JSON.stringify(join(prior, 'app')), JSON.stringify(appRoot));
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {appendFileSync} from 'node:fs';");
change('let resourceRequests=0;', `
const invocationCounts=Object.create(null),originalHandle=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,listener)=>originalHandle(channel,function(...args){invocationCounts[channel]=(invocationCounts[channel]??0)+1;return Reflect.apply(listener,this,args)});
let resourceRequests=0;`);
change('for(let cycle=0;cycle<30;cycle++){', 'for(let cycle=0;cycle<1;cycle++){');
change("phase:'ui2-workbench-lifecycle'", "phase:'idle-listener-diagnostic'");
change('total:30,ticks:', 'total:1,ticks:');
change('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement', 'diagnostic-one-original-lifecycle-before-idle-listener-observation');

const instrumentation = `(() => {
 const prototype=EventTarget.prototype, descriptors={}, wrappers={}, groups=new Map();
 let calls=0, overflow=0;
 for(const method of ['addEventListener','removeEventListener']) {
  const descriptor=Object.getOwnPropertyDescriptor(prototype,method);descriptors[method]=descriptor;
  const original=descriptor.value;
  const wrapper=function(...args) {
   const result=Reflect.apply(original,this,args);
   if(typeof args[0]!=='string')return result;
   calls++;
   const target=this===window?'window':this===document?'document':this instanceof Element?this.tagName:'other-event-target';
   const stack=String(new Error().stack??'').split('\\n').slice(2,10).join('\\n');
   const key=method+'|'+args[0]+'|'+target+'|'+stack;
   let row=groups.get(key);
   if(!row){if(groups.size>=128){overflow++;return result;}row={method,type:args[0],target,stack,count:0};groups.set(key,row);}
   row.count++;return result;
  };
  wrappers[method]=wrapper;Object.defineProperty(prototype,method,{...descriptor,value:wrapper});
 }
 window.__r16IdleListeners={read:()=>({calls,overflow,groups:[...groups.values()].map(r=>({...r}))}),restore:()=>{
  for(const method of Object.keys(descriptors)){if(prototype[method]!==wrappers[method])throw Error('LISTENER_METHOD_CHANGED');Object.defineProperty(prototype,method,descriptors[method]);}
  delete window.__r16IdleListeners;
 }};
})()`;
change("cases.push({id:'diagnostic-one-original-lifecycle-before-idle-listener-observation'", `
await js(${JSON.stringify(instrumentation)});
const listenerSamples=[],idleStart=performance.now();
for(const seconds of [0,30,120]){
 if(seconds)await new Promise(r=>setTimeout(r,Math.max(0,idleStart+seconds*1000-performance.now())));
 const state=await js('({gameUI:!!document.querySelector("[data-game-ui]"),runtime:window.lifecycleRuntime,audio:window.cycleAudio(),listeners:window.__r16IdleListeners.read()})');
 assert.equal(state.gameUI,false);assert.notEqual(state.runtime?.status,'running');assert.equal(state.audio.liveCursors,0);assert.equal(state.audio.contexts.length,0);assert.equal(state.audio.starts,32);assert.equal(state.audio.stops,32);assert.equal(state.audio.decodes,4);assert.equal(resourceRequests,4);
 const dom=await win.webContents.debugger.sendCommand('Memory.getDOMCounters'),heap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');
 const elapsedMs=performance.now()-idleStart;assert(elapsedMs>=seconds*1000-1);
 listenerSamples.push({seconds,elapsedMs,state,dom,heap,main:process.memoryUsage(),invocations:{...invocationCounts},tree:await tree('idle-listeners-'+seconds)});write('listener-samples',listenerSamples);
 console.log(JSON.stringify({phase:'idle-listener-observation',seconds,dom,listenerCalls:state.listeners.calls}));
}
await js('window.__r16IdleListeners.restore();void 0');
const snapshotPath=out+'/terminal-renderer.heapsnapshot';writeFileSync(snapshotPath,'');let snapshotBytes=0;
const snapshotChunk=(_event,method,params)=>{if(method==='HeapProfiler.addHeapSnapshotChunk'){const bytes=Buffer.from(params.chunk);snapshotBytes+=bytes.length;if(snapshotBytes>256*1024*1024)throw Error('SNAPSHOT_SIZE_LIMIT');appendFileSync(snapshotPath,bytes);}};
win.webContents.debugger.on('message',snapshotChunk);
try{await win.webContents.debugger.sendCommand('HeapProfiler.takeHeapSnapshot',{reportProgress:false});}finally{win.webContents.debugger.off('message',snapshotChunk);}
const afterSnapshot={dom:await win.webContents.debugger.sendCommand('Memory.getDOMCounters'),heap:await win.webContents.debugger.sendCommand('Runtime.getHeapUsage')};
write('listener-idle-result',{status:'OBSERVED_NOT_QUALIFIED',qualification:'NOT_RUN',listenerSamples,afterSnapshot,snapshot:{file:snapshotPath,bytes:snapshotBytes,sha256:createHash('sha256').update(readFileSync(snapshotPath)).digest('hex'),terminalOnly:true,canForceGc:true}});
cases.push({id:'diagnostic-one-original-lifecycle-before-idle-listener-observation'`);
// readFileSync is used only after the terminal snapshot, outside all observations.
change("import {appendFileSync} from 'node:fs';", "import {appendFileSync,readFileSync} from 'node:fs';");
change("qualification:'NOT_RUN',scope:'", "qualification:'NOT_RUN',scope:'DIAGNOSTIC ONLY: one original lifetime followed by120s passive IPC/listener observation and a terminal renderer heap snapshot that may forceGC. No later workload and no30cycle/RSSqualification. ");
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
let restored = probe;
for (const edit of [...edits].reverse()) { assert.equal(restored.split(edit.after).length, 2); restored = restored.replace(edit.after, () => edit.before); }
assert.equal(restored, original);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
writeFileSync(join(out, 'specialization.json'), JSON.stringify({ original: join(prior, 'probe.mjs'), candidate: entry, edits, productChanged: false }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
const rendererRoot=join(appRoot,'dist/electron/renderer');
const files = [entry, join(out, 'specialization.json'),join(out,'candidate-asset-jobs-session.ts'),join(out,'module-specialization.json'),...readdirSync(rendererRoot,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))];
await runEngineGate('R16', 'r16-game-ui-audio/1', 'idle-publication-control-diagnostic', 'IDLE_LISTENER_CALLS_AND_TERMINAL_RETENTION_NOT_QUALIFICATION', [{
  id: 'one-original-lifecycle-idle-observers-and-terminal-renderer-heap',
  async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', b => { stdout = (stdout + b).slice(-200000); process.stdout.write(b); });
    child.stderr.on('data', b => { stderr = (stderr + b).slice(-200000); });
    const timer = setTimeout(() => child.kill(), 360000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    reconstructLifecycleRecords(out);
    files.push(...readdirSync(out).filter(n => /[.](json|png|heapsnapshot)$/.test(n)).map(n => join(out, n)));
    const result = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS'); assert.equal(result.cycles, 1);
    const observer = JSON.parse(readFileSync(join(out, 'listener-idle-result.json'), 'utf8'));
    assert.deepEqual(observer.listenerSamples.map((s: { seconds: number }) => s.seconds), [0, 30, 120]);
    assert.equal(observer.listenerSamples.at(-1).state.listeners.overflow, 0);
    assert.equal(hashFile(observer.snapshot.file), observer.snapshot.sha256);
    return { output: out, cycles: 1, idleSeconds: 120, qualification: 'NOT_RUN', terminalSnapshotCanForceGc: true };
  },
}], [process.argv[1]!, sourcePath, 'docs/testing/R16-IDLE-PUBLICATION-CONTROL.json','scripts/engine/r16-idle-publication-candidate.ts', 'scripts/engine/lifecycle-record-writes.ts', ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes), electron], () => files);
