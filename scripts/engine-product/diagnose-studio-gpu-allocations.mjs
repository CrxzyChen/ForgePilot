import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { observerAssertions } from './studio-observer-async-io.mjs';
import { hashFile } from '../engine/evidence.ts';
import { reconstructLifecycleRecords } from '../engine/lifecycle-record-writes.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const contractPath = resolve('docs/development/contracts/N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json'), contract = read(contractPath);
const candidatePath = resolve(contract.candidate), matrixPath = resolve(contract.failure), buildPath = resolve(process.argv[2]);
const candidate = read(candidatePath), matrix = read(matrixPath), build = read(buildPath);
const preflightPath = resolve(process.argv[3]), preflight = read(preflightPath);
assert.equal(preflight.status, 'PASS'); assert.equal(preflight.scope, 'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY');
assert.equal(preflight.cases.length, 2); assert(preflight.cases.every(c => c.status === 'PASS'));
for (const key of ['failures', 'skips', 'changedInputs']) assert.deepEqual(preflight[key], []);
assert.equal(preflight.cases[0].details.dumps, 9); assert.equal(preflight.cases[1].details.status, 'INCOMPLETE');
assert.equal(matrix.status, 'INCOMPLETE_OR_FAILED'); assert.equal(matrix.windows.length, 2);
assert.equal(matrix.windows[1].numeric.status, 'FAIL_SCOPED_MEMORY_CHECKS');
assert.deepEqual(matrix.notRunRepetitions, [3]); assert.deepEqual(matrix.changedInputs, []);
assert.equal(build.status, 'BUILT_NOT_QUALIFIED');
const hashes = { ...candidate.sources, ...candidate.binaries, ...candidate.fixture, ...build.hashes, ...matrix.hashes,
  ...preflight.hashes, ...preflight.artifactHashes, [preflightPath]: hashFile(preflightPath), [build.executable]: build.binarySha256 };
for (const [p, h] of Object.entries(hashes)) assert.equal(hashFile(p), h, p);
const failed = matrix.windows[1].collected.directory;
const originalPath = join(failed, 'probe.mjs'), original = readFileSync(originalPath, 'utf8');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-gpu-attribution-')), root = join(out, 'project');
cpSync(candidate.root, root, { recursive: true, errorOnExist: true, force: false });
const helper = resolve('scripts/engine-product/studio-native-memory-attribution.mjs');
let source = original; const edits = [];
function change(before, after) {
  assert.equal(source.split(before).length, 2, before);
  source = source.replace(before, () => after); edits.push({ before, after });
}
change(JSON.stringify(join(failed, 'startup-policy.json')), JSON.stringify(join(out, 'startup-policy.json')));
change(source.split('\n').find(l => l.startsWith('const out=')), 'const out=' + JSON.stringify(out) + ',root=' + JSON.stringify(root) + ',appRoot=' + JSON.stringify(candidate.appRoot) + ';');
change("import {writeFileSync as writeStartup} from 'node:fs';", "import {writeFileSync as writeStartup} from 'node:fs';import {startStudioNativeMemoryAttribution} from " + JSON.stringify(pathToFileURL(helper).href) + ';');
change('async function probe(){if(started)return;started=true;let failure;try{', 'async function probe(){if(started)return;started=true;let failure,attribution;try{');
change('for(let cycle=0;cycle<39;cycle++){', 'attribution=startStudioNativeMemoryAttribution(out,win.webContents,()=>app.getAppMetrics());for(let cycle=0;cycle<39;cycle++){');
change("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);await attribution.boundary(cycle);console.log");
change('win?.destroy();app.exit(failure?1:0);', 'await attribution?.stop();win?.destroy();app.exit(failure?1:0);');
assert.deepEqual(observerAssertions(source), observerAssertions(original));
let reverse = source;
for (const e of [...edits].reverse()) { assert.equal(reverse.split(e.after).length, 2); reverse = reverse.replace(e.after, () => e.before); }
assert.equal(reverse, original);
const entry = join(out, 'probe.mjs'), method = join(out, 'method.json'); writeFileSync(entry, source);
writeFileSync(method, JSON.stringify({ identity: 'studio-gpu-attribution-method/1', original: originalPath,
  originalSha256: hashFile(originalPath), edits, assertions: observerAssertions(original).length, cycles: 39,
  selectedDumpCycles: contract.boundaries, qualification: 'NOT_RUN' }, null, 2));
for (const p of [process.argv[1], candidatePath, matrixPath, buildPath, contractPath, originalPath, helper, entry, method,
  'scripts/engine-product/studio-observer-async-io.mjs', 'scripts/engine-product/studio-observer-async-writer.mjs']) hashes[resolve(p)] = hashFile(p);
writeFileSync(join(out, 'prepared.json'), JSON.stringify({ identity: 'studio-gpu-attribution/1', hashes, qualification: 'NOT_RUN' }, null, 2));
const syntax = spawnSync(candidate.node, ['--check', entry], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const env = { ...process.env, NODE_OPTIONS: '', AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'compute') }; delete env.ELECTRON_RUN_AS_NODE;
for (const k of Object.keys(env)) if (k.startsWith('AIGAME_STUDIO_') && k.includes('GATE')) delete env[k];
console.log(JSON.stringify({ output: out, status: 'DIAGNOSTIC_STARTED', cycles: 39, qualification: 'NOT_RUN' }));
const child = spawn(build.executable, ['--development', candidate.electron, entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let stdout = '', stderr = '', timedOut = false, handshakeSent = false;
child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
const handshake = setInterval(() => {
  if (!handshakeSent && existsSync(join(out, 'workbench-result.json'))) {
    writeFileSync(join(out, 'observer-stopped.json'), JSON.stringify({ diagnosticOnly: true, numericObserver: 'NOT_RUN' })); handshakeSent = true;
  }
}, 100);
const timer = setTimeout(() => { timedOut = true; spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); }, 1200000);
const exit = await new Promise((yes, no) => { child.once('close', yes); child.once('error', no); }).finally(() => { clearInterval(handshake); clearTimeout(timer); });
writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, timedOut, stdout, stderr }, null, 2));
const workload = existsSync(join(out, 'workbench-result.json')) ? read(join(out, 'workbench-result.json')) : null;
const attribution = existsSync(join(out, 'native-memory-attribution.json')) ? read(join(out, 'native-memory-attribution.json')) : null;
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h).map(([p]) => p);
let reconstructed, reconstructionFailure;
try { reconstructed = reconstructLifecycleRecords(out); } catch (error) { reconstructionFailure = String(error.stack ?? error); }
const startup = existsSync(join(out, 'startup-policy.json')) ? read(join(out, 'startup-policy.json')) : null;
const valid = !timedOut && exit === 0 && workload?.status === 'PASS' && workload.cycles === 39
  && startup?.parent === child.pid && startup.flags === '--max-semi-space-size=4'
  && reconstructed?.cycles === 39 && attribution?.status === 'COLLECTED_DIAGNOSTIC'
  && !changedInputs.length && !reconstructionFailure;
const artifactHashes = Object.fromEntries(readdirSync(out, { withFileTypes: true }).filter(e => e.isFile()).map(e => [join(out, e.name), hashFile(join(out, e.name))]));
const result = { identity: 'studio-gpu-allocation-attribution/1', status: valid ? 'COLLECTED_DIAGNOSTIC' : 'INCOMPLETE', qualification: 'NOT_RUN',
  baseline: matrixPath, exit, timedOut, workloadStatus: workload?.status, completedCycles: workload?.cycles, workloadFailure: workload?.failure,
  attribution: join(out, 'native-memory-attribution.json'), startup, reconstructed, reconstructionFailure, changedInputs, hashes, artifactHashes };
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ result: join(out, 'result.json'), status: result.status, workloadStatus: result.workloadStatus, completedCycles: result.completedCycles }));
if (!valid) process.exitCode = 1;
