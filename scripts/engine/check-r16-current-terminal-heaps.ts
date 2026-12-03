import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2];
const count = Number(process.argv[3]);
assert(sourcePath && [3, 30].includes(count), 'Pass current lifecycle receipt and3 or30');
const receipt = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(receipt.cases[0].status, 'PASS');
assert.deepEqual(receipt.changedInputs, []);
for (const [path, hash] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes }))
  assert.equal(hashFile(path), hash, path);
const prior = dirname(receipt.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-current-terminal-heaps');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, `cycles-${count}-`));
const root = join(out, 'project'), appRoot = join(out, 'app');
cpSync(join(prior, 'project'), root, { recursive: true });
mkdirSync(join(appRoot, 'dist'), { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(join(prior, 'app/dist/electron'), join(appRoot, 'dist/electron'), 'junction');
const original = readFileSync(join(prior, 'probe.mjs'), 'utf8');
let probe = original;
const edits: Array<{ before: string; after: string }> = [];
function change(before: string, after: string) {
  assert.equal(probe.split(before).length, 2, 'Expected unique anchor: ' + before);
  edits.push({ before, after });
  probe = probe.replace(before, () => after);
}
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'project')), JSON.stringify(root));
change(JSON.stringify(join(prior, 'app')), JSON.stringify(appRoot));
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {Session} from 'node:inspector';import {appendFileSync,statSync,readFileSync} from 'node:fs';");
if (count === 3) change('for(let cycle=0;cycle<30;cycle++){', 'for(let cycle=0;cycle<3;cycle++){');
change("phase:'ui2-workbench-lifecycle'", "phase:'terminal-heaps-diagnostic'");
change('total:30,ticks:', `total:${count},ticks:`);
change('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement', `diagnostic-${count}-complete-lifetimes-before-terminal-snapshots`);
change("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.", "scope:'DIAGNOSTIC ONLY: terminal main/renderer heap snapshots may force GC after all lifecycle observations; no RSS or timing qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.");
// Snapshots occur only after the original complete-workload success assertion.
const end = 'parent:{pid:process.pid,creationTime:identity.creationTime},warmClosed});';
change(end, end + `
const inspector=new Session();inspector.connect();
const mainCommand=(method,params={})=>new Promise((yes,no)=>inspector.post(method,params,(error,result)=>error?no(error):yes(result)));
const rendererCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
const beforeSnapshots={main:process.memoryUsage(),renderer:await rendererCommand('Runtime.getHeapUsage'),dom:await rendererCommand('Memory.getDOMCounters'),cycles:cycles.length};
write('before-terminal-snapshots',beforeSnapshots);
for(const host of ['main','renderer']){
 const file=out+'/terminal-'+host+'.heapsnapshot';let bytes=0,overflow=false;writeFileSync(file,'');
 const chunk=value=>{bytes+=Buffer.byteLength(value);if(bytes>256*1024*1024){overflow=true;return;}appendFileSync(file,value);};
 const listener=host==='main'?message=>chunk(message.params.chunk):(_event,method,params)=>{if(method==='HeapProfiler.addHeapSnapshotChunk')chunk(params.chunk)};
 if(host==='main')inspector.on('HeapProfiler.addHeapSnapshotChunk',listener);else win.webContents.debugger.on('message',listener);
 try{await (host==='main'?mainCommand:rendererCommand)('HeapProfiler.takeHeapSnapshot',{reportProgress:false});}
 finally{if(host==='main')inspector.off('HeapProfiler.addHeapSnapshotChunk',listener);else win.webContents.debugger.off('message',listener);}
 assert(!overflow&&bytes>1000&&statSync(file).size===bytes,'Snapshot missing or exceeded256MiB');
 write('terminal-'+host+'-snapshot',{file,bytes,sha256:createHash('sha256').update(readFileSync(file)).digest('hex'),note:'Terminal GC diagnostic only; no subsequent workload or acceptance RSS.'});
}
write('after-terminal-snapshots',{main:process.memoryUsage(),renderer:await rendererCommand('Runtime.getHeapUsage'),dom:await rendererCommand('Memory.getDOMCounters')});
inspector.disconnect();
`);
const entry = join(out, 'probe.mjs');
writeFileSync(entry, probe);
let recovered = probe;
for (const edit of [...edits].reverse()) {
  assert.equal(recovered.split(edit.after).length, 2);
  recovered = recovered.replace(edit.after, () => edit.before);
}
assert.equal(recovered, original, 'All original assertions preserved');
const specialization = join(out, 'specialization.json');
writeFileSync(specialization, JSON.stringify({ source: sourcePath, original: join(prior, 'probe.mjs'), originalSha256: hashFile(join(prior, 'probe.mjs')), candidate: entry, candidateSha256: hashFile(entry), count, edits, productChange: false }, null, 2));
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
writeFileSync(join(out, 'syntax-check.json'), JSON.stringify(syntax));
assert.equal(syntax.status, 0, syntax.stderr);
const electron = createRequire(import.meta.url)('electron') as string;
const files = [entry, specialization];
await runEngineGate('R16', 'r16-game-ui-audio/1', `current-terminal-heaps-${count}`, 'TERMINAL_GC_DIAGNOSTIC_NOT_PERFORMANCE', [{
  id: `current-build-${count}-complete-lifetimes-then-main-and-renderer-snapshots`,
  async run() {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env))
      if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', b => { stdout = (stdout + b).slice(-200000); process.stdout.write(b); });
    child.stderr.on('data', b => { stderr = (stderr + b).slice(-200000); });
    const timer = setTimeout(() => child.kill(), 900000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    reconstructLifecycleRecords(out);
    files.push(...readdirSync(out).filter(n => /[.](json|png|heapsnapshot)$/.test(n)).map(n => join(out, n)));
    const result = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(result));
    assert.equal(result.status, 'PASS');
    assert.equal(result.cycles, count);
    const rows = JSON.parse(readFileSync(join(out, 'cycles.json'), 'utf8'));
    assert.equal(rows.length, count);
    for (const [i, row] of rows.entries()) {
      assert.equal(row.completedFrames, 120);
      assert.equal(row.audioClosed.starts, (i + 1) * 32);
      assert.equal(row.audioClosed.stops, row.audioClosed.starts);
      assert.equal(row.audioReady.resourceRequests, (i + 1) * 4);
      assert.equal(row.audioReady.wavHashes, (i + 1) * 8);
      assert.equal(row.audioReady.decodes, 4);
    }
    for (const host of ['main', 'renderer']) {
      const snapshot = JSON.parse(readFileSync(join(out, `terminal-${host}-snapshot.json`), 'utf8'));
      assert.equal(hashFile(snapshot.file), snapshot.sha256);
      assert.equal(readFileSync(snapshot.file).length, snapshot.bytes);
    }
    return { output: out, receipt: join(out, 'workbench-result.json'), cycles: count, qualification: 'NOT_RUN', scope: 'Terminal snapshots may force GC; no subsequent workload. Diagnostic only.' };
  },
}], [process.argv[1]!, sourcePath, 'docs/testing/R16-CURRENT-TERMINAL-HEAPS.json', 'scripts/engine/lifecycle-record-writes.ts', ...Object.keys(receipt.hashes), ...Object.keys(receipt.artifactHashes), electron], () => files);
