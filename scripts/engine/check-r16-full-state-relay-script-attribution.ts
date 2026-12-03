import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const sourcePath = process.argv[2];
assert(sourcePath, 'Pass the current completed thirty-cycle receipt');
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS');
assert.deepEqual(source.changedInputs, []); assert.deepEqual(source.skips, []);
for (const [path, hash] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(path), hash, path);
const previous = dirname(source.cases[0].details.receipt);
const appRoot = join(previous, 'app');
const base = resolve('artifacts/engine-functional/r16-full-state-relay-script-attribution');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
cpSync(join(previous, 'project'), root, { recursive: true });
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
replace("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {Session} from 'node:inspector';");
replace('for(let cycle=0;cycle<30;cycle++){', `
const sampling={samplingInterval:65536,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
const rendererCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
const mainInspector=new Session();mainInspector.connect();
const mainCommand=(method,params={})=>new Promise((yes,no)=>mainInspector.post(method,params,(error,result)=>error?no(error):yes(result)));
const samplingStarted=performance.now();
const rendererReply=await rendererCommand('HeapProfiler.startSampling',sampling);
const mainReply=await mainCommand('HeapProfiler.startSampling',sampling);
write('allocation-start',{sampling,samplingStarted,rendererReply,mainReply});
async function sampleAllocation(cycle){
 const started=performance.now(),reply=await rendererCommand('HeapProfiler.getSamplingProfile'),completed=performance.now();
 assert(reply.profile.head&&Array.isArray(reply.profile.samples));write('renderer-allocations-'+cycle,{cycle,started,completed,reply});
 if(cycle===5){
  const mainStarted=performance.now(),main=await mainCommand('HeapProfiler.stopSampling'),mainCompleted=performance.now();
  mainInspector.disconnect();write('main-allocations',{started:mainStarted,completed:mainCompleted,reply:main});
  write('allocation-stop',await rendererCommand('HeapProfiler.stopSampling'));
  // Source retrieval happens after BOTH samplers stop; never execute sources.
  const scripts=new Map(),parsed=(_event,method,params)=>{if(method==='Debugger.scriptParsed')scripts.set(params.scriptId,params);};
  win.webContents.debugger.on('message',parsed);
  const capturedAt=performance.now(),sources=[];
  try{
   await rendererCommand('Debugger.enable');
   const selected=new Map();
   function select(node){const f=node.callFrame;if(!f.url&&f.scriptId!=='0'&&Number(f.scriptId)>0)selected.set(f.scriptId,true);for(const child of node.children)select(child);}
   select(reply.profile.head);
   for(const scriptId of selected.keys()){
    const metadata=scripts.get(scriptId);assert(metadata,'Missing parsed metadata for '+scriptId);
    const source=await rendererCommand('Debugger.getScriptSource',{scriptId});
    assert(typeof source.scriptSource==='string'&&source.scriptSource.length>0);
    sources.push({scriptId,metadata,...source});
   }
   write('anonymous-script-sources',{capturedAt,completedAt:performance.now(),afterBothSamplersStopped:true,sources});
  }finally{await rendererCommand('Debugger.disable');win.webContents.debugger.off('message',parsed);}

 }
}
for(let cycle=0;cycle<6;cycle++){`);
replace("write('cycles',cycles);console.log", "write('cycles',cycles);await sampleAllocation(cycle);console.log");
replace('total:30,ticks:', 'total:6,ticks:');
replace('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement', 'current-six-cycle-allocation-attribution-not-memory-qualification');
replace("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.", "scope:'DIAGNOSTIC: six cycles with renderer and main allocation sampling; no memory qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.");
// Preserve the original full legacy observer alongside the production MessagePort.
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const manifest = join(out, 'specialization.json');
writeFileSync(manifest, JSON.stringify({ source: sourcePath, original: originalPath, originalSha256: hashFile(originalPath),
  candidate: entry, candidateSha256: hashFile(entry), edits, appRoot, productChange: false }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
const allFiles = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const inputs = [...Object.keys(source.hashes), sourcePath, originalPath, electron,
  ...allFiles(root).filter(p => !p.includes('.aigame\\local')),
  'scripts/engine/check-r16-full-state-relay-script-attribution.ts', 'docs/testing/R16-FULL-STATE-RELAY-SCRIPT-ATTRIBUTION.json'];
await runEngineGate('R16', 'r16-full-state-relay-script-attribution/1', 'full-state-relay-script-attribution', 'CUMULATIVE_ALLOCATION_ATTRIBUTION_NOT_RSS_QUALIFICATION', [
  { id: 'current-build-six-original-mixed-cycles-and-both-allocation-profiles', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; process.stdout.write(data); });
    child.stderr.on('data', data => { stderr += data; });
    const timer = setTimeout(() => child.kill(), 300000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ executable: electron, args: [entry], exit, stdout, stderr }, null, 2));
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, 6);
    assert.deepEqual(raw.errors, []); assert.equal(raw.cases.length, 1); assert.equal(raw.cases[0].status, 'PASS');
    for (const name of [...Array.from({ length: 6 }, (_, i) => 'renderer-allocations-' + i), 'main-allocations']) {
      const r = JSON.parse(readFileSync(join(out, name + '.json'), 'utf8'));
      assert(r.completed >= r.started); assert(r.reply.profile.head); assert(r.reply.profile.samples.length > 0);
    }
    return { output: out, appRoot, cycles: 6, specialization: manifest, qualification: 'NOT_RUN' };
  } },
], [...new Set(inputs)], () => allFiles(out).filter(p => !p.includes('\\project\\')));
