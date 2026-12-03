import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { hashFile } from './evidence.ts';

const sourcePath = resolve(process.argv[2]);
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS');
assert.deepEqual(source.changedInputs, []);
for (const [path, hash] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(path), hash, path);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-winheap-pid');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'), appRoot = join(out, 'app'), control = join(out, 'control');
mkdirSync(join(appRoot, 'dist'), { recursive: true });
mkdirSync(control);
cpSync(join(prior, 'project'), root, { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(join(prior, 'app/dist/electron'), join(appRoot, 'dist/electron'), 'junction');
const nonce = randomUUID().replaceAll('-', '');
let probe = readFileSync(join(prior, 'probe.mjs'), 'utf8');
const original = probe, edits = [];
function change(before, after) {
  assert.equal(probe.split(before).length, 2, before);
  edits.push({ before, after });
  probe = probe.replace(before, () => after);
}
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'project')), JSON.stringify(root));
change(JSON.stringify(join(prior, 'app')), JSON.stringify(appRoot));
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {existsSync,readFileSync} from 'node:fs';");
change('for(let cycle=0;cycle<30;cycle++){', `
const heapControl=${JSON.stringify(control)},heapNonce=${JSON.stringify(nonce)};
const gpu=app.getAppMetrics().filter(p=>p.type==='GPU');assert.equal(gpu.length,1);
const target=initialTree.processes.find(p=>p.pid===gpu[0].pid);assert(target&&target.status==='MEASURED');
const heapIdentity={nonce:heapNonce,parentPid:process.pid,parentBirth:rootBirth,gpuPid:target.pid,gpuBirth:target.birthFileTime100ns};
const heapCue=name=>writeFileSync(heapControl+'/'+name+'.json',JSON.stringify(heapIdentity));
async function heapWait(wanted){for(let i=0;i<1200;i++){const path=heapControl+'/state.json';if(existsSync(path)){const state=JSON.parse(readFileSync(path,'utf8'));assert.equal(state.nonce,heapNonce);if(state.state==='FAILED')throw Error('WINHEAP_RECORDER:'+state.failure);if(state.state===wanted)return;}await new Promise(r=>setTimeout(r,100));}throw Error('WINHEAP_RECORDER_TIMEOUT:'+wanted);}
heapCue('start');await heapWait('CAPTURING');
for(let cycle=0;cycle<30;cycle++){`);
change("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);if(cycle===2){heapCue('snapshot-3');await heapWait('SNAPSHOT_3');}if(cycle===29){heapCue('snapshot-30');await heapWait('STOPPED');}console.log");
change("phase:'ui2-workbench-lifecycle'", "phase:'winheap-pid-diagnostic'");
change("qualification:'NOT_RUN',scope:'", "qualification:'NOT_RUN',scope:'DIAGNOSTIC ONLY: Windows heap snapshots of the owned GPU PID aftercycles3and30. Recorder waits/stacktracking perturb timing andmemory. No RSSqualification. ");
const entry = join(out, 'probe.mjs');
writeFileSync(entry, probe);
let restored = probe;
for (const edit of [...edits].reverse()) { assert.equal(restored.split(edit.after).length, 2); restored = restored.replace(edit.after, () => edit.before); }
assert.equal(restored, original);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const specialization = join(out, 'specialization.json');
writeFileSync(specialization, JSON.stringify({ original: join(prior, 'probe.mjs'), candidate: entry, edits, productChanged: false }, null, 2));
const pythonResult = spawnSync('python', ['-c', 'import sys;print(sys.executable)'], { encoding: 'utf8', windowsHide: true });
assert.equal(pythonResult.status, 0, pythonResult.stderr);
const python = pythonResult.stdout.trim(), electron = createRequire(import.meta.url)('electron'), wpr = join(process.env.SystemRoot, 'System32/wpr.exe');
const files = [process.argv[1], sourcePath, ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes), entry, specialization, 'scripts/engine/capture-r16-winheap-pid.py', 'scripts/engine/run-r16-winheap-pid.mjs', 'scripts/engine/probe-r16-process-identity.py', 'scripts/engine/owned-process-tree.py', 'scripts/engine/lifecycle-record-writes.ts', 'docs/testing/R16-WINHEAP-PID-SNAPSHOT.json', process.execPath, python, electron, wpr];
const hashes = Object.fromEntries([...new Set(files.map(p => resolve(p)))].map(p => [p, hashFile(p)]));
const request = { identity: 'r16-winheap-pid-snapshot/1', nonce, out, control, entry, electron, python, source: sourcePath, node: process.execPath, hashes, toolPaths: [process.execPath, python, electron, wpr], qualification: 'NOT_RUN' };
const path = join(out, 'request.json');
writeFileSync(path, JSON.stringify(request, null, 2));
console.log(JSON.stringify({ status: 'PREPARED_NOT_CAPTURED', request: path, bindings: Object.keys(hashes).length }));
