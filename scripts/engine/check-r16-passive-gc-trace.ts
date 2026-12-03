import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2]!;
const count = 30;
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []);
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-passive-gc-trace'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), appRoot = join(out, 'app'), root = join(out, 'project');
cpSync(join(prior, 'project'), root, { recursive: true });
mkdirSync(join(appRoot, 'dist'), { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(join(prior,'app/dist/electron'),join(appRoot,'dist/electron'),'junction');
const originalPath = join(prior, 'probe.mjs'); let probe = readFileSync(originalPath, 'utf8');
const probeEdits: Array<{ before: string; after: string }> = [];
function change(before: string, after: string) { assert.equal(probe.split(before).length, 2); probe = probe.replace(before, () => after); probeEdits.push({ before, after }); }
const paths = probe.split('\n').find(line => line.startsWith('const out='))!;
change(paths, `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {appendFileSync} from 'node:fs';import {getHeapSpaceStatistics} from 'node:v8';");
change('let win,started=false;', 'let win,started=false,finishTrace=async()=>{};');
change('for(let cycle=0;cycle<30;cycle++){', `
const gcMarkers=[];const traceCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
await traceCommand('Tracing.start',{categories:'-*,v8,cppgc,disabled-by-default-v8.gc,disabled-by-default-v8.gc_stats,disabled-by-default-cppgc',transferMode:'ReturnAsStream',streamFormat:'json'});
let tracing=true;
finishTrace=async()=>{
 if(!tracing)return;tracing=false;let listener;
 const completed=new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('TRACE_COMPLETION_TIMEOUT')),15000);listener=(_event,method,params)=>{if(method==='Tracing.tracingComplete'){clearTimeout(timer);yes(params);}};win.webContents.debugger.on('message',listener);});
 try{await traceCommand('Tracing.end');const result=await completed;assert(result.stream&&!result.dataLossOccurred,'Trace missing or truncated');const path=out+'/passive-gc-trace.json';writeFileSync(path,'');let bytes=0;
 try{for(;;){const part=await traceCommand('IO.read',{handle:result.stream,size:1048576});const data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=128*1024*1024,'TRACE_SIZE_LIMIT');appendFileSync(path,data);if(part.eof)break;}}finally{await traceCommand('IO.close',{handle:result.stream});}
 write('trace-result',{status:'COLLECTED',bytes,dataLossOccurred:result.dataLossOccurred??false,qualification:'NOT_RUN',forcedGc:false});
 }finally{win.webContents.debugger.off('message',listener);}
};
for(let cycle=0;cycle<30;cycle++){`);
change("phase:'ui2-workbench-lifecycle'", "phase:'passive-gc-trace'");
change("scope:'Mixed UI200/audio32", "scope:'DIAGNOSTIC PASSIVE GC TRACE; original30lifetimes, not memory qualification. Mixed UI200/audio32");
change("}finally{await call('runtime.stop')", "}finally{await finishTrace().catch(e=>{failure??=String(e);errors.push(String(e));});await call('runtime.stop')");
change("write('cycle-'+cycle,sample);", `write('cycle-'+cycle,sample);const gcMarker={cycle,syncId:'r16-close-'+cycle,pid:process.pid,requestedAt:performance.now(),spaces:getHeapSpaceStatistics()};await traceCommand('Tracing.recordClockSyncMarker',{syncId:gcMarker.syncId});gcMarker.completedAt=performance.now();gcMarkers.push(gcMarker);write('gc-markers',gcMarkers);`);
let restored=probe;for(const edit of [...probeEdits].reverse()){assert.equal(restored.split(edit.after).length,2);restored=restored.replace(edit.after,()=>edit.before);}assert.equal(restored,readFileSync(originalPath,'utf8'));
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true }); assert.equal(syntax.status, 0, syntax.stderr);
const manifest = join(out,'specialization.json');writeFileSync(manifest,JSON.stringify({sourcePath,originalPath,originalSha256:hashFile(originalPath),candidateProbe:entry,candidateProbeSha256:hashFile(entry),probeEdits,count,productChanged:false,qualification:'NOT_RUN'},null,2));
const electron = createRequire(import.meta.url)('electron') as string;
const files = () => {
  const result: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || entry.name === 'user-data' || entry.name === 'project') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path); else if (entry.isFile()) result.push(path);
    }
  }
  walk(out); return result;
};
await runEngineGate('R16', 'r16-passive-gc-trace/1', 'passive-gc-trace', 'PASSIVE_GC_DIAGNOSTIC_NOT_QUALIFICATION', [
  { id: 'original-workload-and-retirement', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 900000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    reconstructLifecycleRecords(out);
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, count); assert.deepEqual(raw.errors, []);assert.equal(raw.consoleErrors.filter((e:{level:number})=>e.level>=3).length,0);const trace=JSON.parse(readFileSync(join(out,'trace-result.json'),'utf8'));assert.equal(trace.status,'COLLECTED');assert.equal(trace.dataLossOccurred,false);
    return { output: out, receipt: join(out, 'workbench-result.json'), manifest, cycles: count };
  } },
], [...new Set([process.argv[1]!,sourcePath,originalPath,entry,manifest,electron,
 'docs/testing/R16-PASSIVE-GC-TRACE.json','scripts/engine/lifecycle-record-writes.ts',...Object.keys(source.hashes),...Object.keys(source.artifactHashes)])],files);
