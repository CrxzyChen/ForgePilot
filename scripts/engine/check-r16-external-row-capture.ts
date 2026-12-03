import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2]!;
const count = 3;
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []);
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-external-row-capture'); mkdirSync(base, { recursive: true });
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
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {appendFileSync} from 'node:fs';");
change('let win,started=false;', 'let win,started=false,finishTrace=async()=>{},rowCapture;');
change('for(let cycle=0;cycle<30;cycle++){', `
const traceCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
await traceCommand('Tracing.start',{categories:'-*,gpu.angle.texture_metrics,disabled-by-default-skia.gpu.cache,disabled-by-default-viz.surface_lifetime,disabled-by-default-gpu.service',transferMode:'ReturnAsStream',streamFormat:'json'});
let tracing=true;
finishTrace=async()=>{
 if(!tracing)return;tracing=false;let listener;
 const completed=new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('TRACE_COMPLETION_TIMEOUT')),15000);listener=(_event,method,params)=>{if(method==='Tracing.tracingComplete'){clearTimeout(timer);yes(params);}};win.webContents.debugger.on('message',listener);});
 try{await traceCommand('Tracing.end');const result=await completed;assert(result.stream&&!result.dataLossOccurred,'Trace missing or truncated');const path=out+'/gpu-resource-trace.json';writeFileSync(path,'');let bytes=0;
 try{for(;;){const part=await traceCommand('IO.read',{handle:result.stream,size:1048576});const data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=128*1024*1024,'TRACE_SIZE_LIMIT');appendFileSync(path,data);if(part.eof)break;}}finally{await traceCommand('IO.close',{handle:result.stream});}
 write('trace-result',{status:'COLLECTED',bytes,dataLossOccurred:result.dataLossOccurred??false,qualification:'NOT_RUN',forcedGc:false});
 }finally{win.webContents.debugger.off('message',listener);}
};
for(let cycle=0;cycle<3;cycle++){`);
change('total:30,ticks:', 'total:3,ticks:');
change('same-real-Workbench-parent-30-cycles120-', 'diagnostic-three-lifetimes-cycles120-');
change("phase:'ui2-workbench-lifecycle'", "phase:'external-row-capture'");
change("scope:'Mixed UI200/audio32", "scope:'DIAGNOSTIC GPU RESOURCE TRACE; three lifetimes, not memory qualification. Mixed UI200/audio32");
change("}finally{await call('runtime.stop')", "}finally{await finishTrace().catch(e=>{failure??=String(e);errors.push(String(e));});await call('runtime.stop')");
const helperPath=resolve('scripts/engine/r16-owned-row-capture.mjs');
const observerPath=resolve('scripts/engine/r16-owned-row-capture.py');
const helperUrl=(await import('node:url')).pathToFileURL(helperPath).href;
change("const initialTree=await tree('initial');", `
win.setPosition(16,16);win.setAlwaysOnTop(true);win.showInactive();
const ownerProbe=await new Promise((yes,no)=>execFile('python',['-X','utf8',${JSON.stringify(resolve('scripts/engine/owned-process-tree.py'))},String(process.pid)],{windowsHide:true,timeout:15000,encoding:'utf8'},(error,stdout,stderr)=>error?no(error):yes({stdout,stderr})));
write('observer-owner-probe',ownerProbe);const ownerTree=JSON.parse(ownerProbe.stdout);assert.equal(ownerTree.status,'MEASURED');
rowCapture=await (await import(${JSON.stringify(helperUrl)})).openRowCapture(win,ownerTree.rootBirth,${JSON.stringify(observerPath)});
write('observer-ready',{observerPid:rowCapture.pid,identity:rowCapture.identity});
const initialTree=await tree('initial');`);
change('image=await screenshot({x:Math.round(rect.x*z),y:Math.round(rect.y*z),width:Math.round(rect.width*z),height:Math.round(rect.height*z)});','image=await rowCapture.capture({x:Math.round(rect.x*z),y:Math.round(rect.y*z),width:Math.round(rect.width*z),height:Math.round(rect.height*z)});');
change("assert.deepEqual(nativeImage.createFromBuffer(cdp).toBitmap(),nativeImage.createFromBuffer(electron).toBitmap());", `assert.deepEqual(nativeImage.createFromBuffer(cdp).toBitmap(),nativeImage.createFromBuffer(electron).toBitmap());
 const expectedRgb=createHash('sha256').update(nativeImage.createFromBuffer(electron).toBitmap()).digest('hex'),staticAttempts=[];let candidate,actualRgb;
 for(let attempt=0;attempt<20;attempt++){candidate=await rowCapture.capture(clip);actualRgb=createHash('sha256').update(nativeImage.createFromBuffer(candidate).toBitmap()).digest('hex');staticAttempts.push({attempt,observerId:rowCapture.rows.at(-1).id,actualRgb,expectedRgb});if(actualRgb===expectedRgb)break;await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');}
 write('capture-pair-'+expectedDpi+'-external-attempts',staticAttempts);writeFileSync(out+'/capture-pair-'+expectedDpi+'-external.png',candidate);assert.deepEqual(await geometry(),before);assert.equal(actualRgb,expectedRgb,'External desktop RGB exact paused-pixel equality');`);
change("await finishTrace().catch(e=>{failure??=String(e);errors.push(String(e));});await call('runtime.stop')", "await finishTrace().catch(e=>{failure??=String(e);errors.push(String(e));});if(rowCapture){write('external-captures',rowCapture.rows);await rowCapture.close().then(r=>write('observer-closed',r)).catch(e=>{failure??=String(e);errors.push(String(e));});}await call('runtime.stop')");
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
await runEngineGate('R16', 'r16-external-row-capture/2', 'external-row-capture', 'GPU_RESOURCE_TRACE_CAPABILITY_NOT_QUALIFICATION', [
  { id: 'original-three-lifetimes-pixel-equivalence-and-retirement', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 900000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    reconstructLifecycleRecords(out);
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, count); assert.deepEqual(raw.errors, []);assert.equal(raw.consoleErrors.filter((e:{level:number})=>e.level>=3).length,0);const trace=JSON.parse(readFileSync(join(out,'trace-result.json'),'utf8'));assert.equal(trace.status,'COLLECTED');assert.equal(trace.dataLossOccurred,false);const closed=JSON.parse(readFileSync(join(out,'observer-closed.json'),'utf8'));assert.equal(closed.exit,0);assert(closed.captures>=363);
    return { output: out, receipt: join(out, 'workbench-result.json'), manifest, cycles: count };
  } },
], [...new Set([process.argv[1]!,sourcePath,originalPath,entry,manifest,electron,helperPath,observerPath,
 'docs/testing/R16-EXTERNAL-ROW-CAPTURE.json','scripts/engine/lifecycle-record-writes.ts',...Object.keys(source.hashes),...Object.keys(source.artifactHashes)])],files);
