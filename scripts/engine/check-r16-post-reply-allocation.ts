import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, lstatSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2];
assert(sourcePath, 'Pass the current completed thirty-cycle receipt');
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS');
assert.deepEqual(source.changedInputs, []); assert.deepEqual(source.skips, []);
const priorClient = 'artifacts/engine-functional/r16-native-reply-single-chunk/original.ts';
for (const [path, hash] of Object.entries({ ...source.hashes, ...source.artifactHashes })) {
  const historical = path.replaceAll('\\', '/').endsWith('studio/runtime-host/adapters/native-runtime-client.ts') ? priorClient : path;
  assert.equal(hashFile(historical), hash, path);
}
const previous = dirname(source.cases[0].details.receipt);

const base = resolve('artifacts/engine-functional/r16-post-reply-allocation');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
cpSync(join(previous, 'project'), root, { recursive: true });
const appRoot = join(out, 'app'), buildRoot = join(appRoot, 'dist/electron');
mkdirSync(appRoot, { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
const originalPath = join(previous, 'probe.mjs');
const original = readFileSync(originalPath, 'utf8');
let probe = original;
const edits: Array<{ before: string; after: string }> = [];
function replace(before: string, after: string) {
  assert.equal(probe.split(before).length, 2, before);
  probe = probe.replace(before, after); edits.push({ before, after });
}
const originalPaths = original.split('\n').find(line => line.startsWith('const out='));
assert(originalPaths);
replace(originalPaths, `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
replace("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {Session} from 'node:inspector';import {getHeapSpaceStatistics} from 'node:v8';import {PerformanceObserver} from 'node:perf_hooks';");
replace('for(let cycle=0;cycle<30;cycle++){', `
const sampling={samplingInterval:65536,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
const mainInspector=new Session();mainInspector.connect();
const mainCommand=(method,params={})=>new Promise((yes,no)=>mainInspector.post(method,params,(error,result)=>error?no(error):yes(result)));
const mainScripts=new Map(), rendererScripts=new Map();
const rendererCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
const rendererScriptListener=(_event,method,params)=>{if(method==='Debugger.scriptParsed')rendererScripts.set(params.scriptId,params)};
win.webContents.debugger.on('message',rendererScriptListener);
await rendererCommand('Debugger.enable');
mainInspector.on('Debugger.scriptParsed',event=>mainScripts.set(event.params.scriptId,event.params));
await mainCommand('Debugger.enable');
async function captureSources(role,profile,command,metadata){
 const ids=new Set();const walk=node=>{const id=node.callFrame?.scriptId;if(id&&id!=='0')ids.add(id);for(const child of node.children??[])walk(child)};walk(profile.head);
 const rows=[];let totalBytes=0,index=0;for(const id of ids){
  const row={scriptId:id,metadata:metadata.get(id)??null};
  if(index>=512){rows.push({...row,status:'SCRIPT_COUNT_BOUND'});continue;}
  const sourceIndex=index++;
  try{const reply=await command('Debugger.getScriptSource',{scriptId:id});const source=reply.scriptSource;assert.equal(typeof source,'string');const bytes=Buffer.byteLength(source);totalBytes+=bytes;
   if(totalBytes>67108864){rows.push({...row,status:'TOTAL_BYTE_BOUND',bytes});continue;}
   const file=role+'-script-'+sourceIndex+'.js';writeFileSync(out+'/'+file,source);rows.push({...row,status:'CAPTURED',file,bytes,sha256:createHash('sha256').update(source).digest('hex')});
  }catch(error){rows.push({...row,status:'UNAVAILABLE',error:String(error)})}
 }
 write(role+'-script-sources',{role,requested:ids.size,totalBytes,rows,limits:{scripts:512,bytes:67108864},scope:'Actual profile-referenced script sources after original measurement; unknown sources remain explicit.'});
}
const gcEvents=[];let gcOverflow=0;
const acceptGc=list=>{for(const entry of list){if(gcEvents.length<8192)gcEvents.push({startTime:entry.startTime,duration:entry.duration,detail:entry.detail});else gcOverflow++;}};
const gcObserver=new PerformanceObserver(list=>acceptGc(list.getEntries()));gcObserver.observe({entryTypes:['gc']});
const samplingStarted=performance.now();
const mainReply=await mainCommand('HeapProfiler.startSampling',sampling);
const rendererReply=await rendererCommand('HeapProfiler.startSampling',sampling);
write('allocation-start',{sampling,samplingStarted,mainReply,rendererReply});
async function sampleAllocation(cycle){
 write('main-spaces-'+cycle,{cycle,at:performance.now(),memory:process.memoryUsage(),spaces:getHeapSpaceStatistics()});
 write('renderer-heap-'+cycle,{cycle,at:performance.now(),usage:await rendererCommand('Runtime.getHeapUsage')});
 if(cycle===5){
  const started=performance.now(),reply=await mainCommand(cycle===5?'HeapProfiler.stopSampling':'HeapProfiler.getSamplingProfile'),completed=performance.now();
  assert(reply.profile.head&&Array.isArray(reply.profile.samples));write('main-allocations-'+cycle,{cycle,started,completed,reply});
  if(cycle===5){
   acceptGc(gcObserver.takeRecords());gcObserver.disconnect();write('natural-gc',{samplingStarted,completed,gcEvents,gcOverflow,forced:false});assert.equal(gcOverflow,0);
   const rendererStarted=performance.now(),renderer=await rendererCommand('HeapProfiler.stopSampling'),rendererCompleted=performance.now();
   write('renderer-allocations-5',{cycle,started:rendererStarted,completed:rendererCompleted,reply:renderer});
   await captureSources('renderer',renderer.profile,rendererCommand,rendererScripts);
   win.webContents.debugger.off('message',rendererScriptListener);
   await captureSources('main',reply.profile,mainCommand,mainScripts);mainInspector.disconnect();
  }
 }
}
for(let cycle=0;cycle<6;cycle++){`);
replace("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);await sampleAllocation(cycle);console.log");
replace('total:30,ticks:', 'total:6,ticks:');
replace('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement', 'current-six-cycle-post-reply-allocation-diagnostic-not-memory-qualification');
replace("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.", "scope:'DIAGNOSTIC: six cycles with both-process allocation/main heapspace/naturalGC sampling; no memory qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.");
let reversed=probe;for(const edit of [...edits].reverse())reversed=reversed.replace(edit.after,edit.before);assert.equal(reversed,original);
// Preserve the original full legacy observer alongside the production MessagePort.
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const manifest = join(out, 'specialization.json');
writeFileSync(manifest, JSON.stringify({ source: sourcePath, original: originalPath, originalSha256: hashFile(originalPath),
  candidate: entry, candidateSha256: hashFile(entry), edits, appRoot, productChange: 'Current rebuild after native-reply-single-chunk; historical probe only, no product instrumentation.' }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
function allFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name), stat = lstatSync(path);
    if (stat.isSymbolicLink()) return [];
    return stat.isDirectory() ? allFiles(path) : stat.isFile() ? [path] : [];
  });
}
const inputs = [priorClient, 'scripts/build-electron.mjs', 'package-lock.json', 'scripts/engine/lifecycle-record-writes.ts', ...Object.keys(source.hashes), sourcePath, originalPath, electron,
  ...allFiles(root).filter(p => !p.includes('.aigame\\local')),
  'scripts/engine/check-r16-post-reply-allocation.ts', 'docs/testing/R16-POST-REPLY-ALLOCATION.json'];
await runEngineGate('R16', 'r16-post-reply-allocation/1', 'post-reply-allocation', 'CUMULATIVE_ALLOCATION_ATTRIBUTION_NOT_RSS_QUALIFICATION', [
  { id: 'current-build-six-original-cycles-main-and-renderer-profiles', async run() {
    const built = spawnSync(process.execPath, ['scripts/build-electron.mjs'], {
      env: { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot }, encoding: 'utf8', windowsHide: true, timeout: 240000, maxBuffer: 32*1024*1024 });
    writeFileSync(join(out,'build.json'),JSON.stringify({exit:built.status,error:built.error?.message,stdout:built.stdout,stderr:built.stderr},null,2));
    assert.equal(built.status,0,built.stderr);
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; process.stdout.write(data); });
    child.stderr.on('data', data => { stderr += data; });
    const timer = setTimeout(() => child.kill(), 480000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ executable: electron, args: [entry], exit, stdout, stderr }, null, 2));
    const reconstructed = reconstructLifecycleRecords(out);
    writeFileSync(join(out,'reconstruction.json'),JSON.stringify({...reconstructed,childExit:exit,afterChildExit:true}));
    assert.equal(reconstructed.cycles,6);assert.equal(reconstructed.observations,13);
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, 6);
    assert.deepEqual(raw.errors, []); assert.equal(raw.cases.length, 1); assert.equal(raw.cases[0].status, 'PASS');
    for (const name of ['main-allocations-5','renderer-allocations-5']) {
      const r = JSON.parse(readFileSync(join(out, name + '.json'), 'utf8'));
      assert(r.completed >= r.started); assert(r.reply.profile.head); assert(r.reply.profile.samples.length > 0);
    }
    return { output: out, appRoot, cycles: 6, specialization: manifest, qualification: 'NOT_RUN' };
  } },
], [...new Set(inputs)], () => allFiles(out).filter(p => !p.includes('\\project\\')));
