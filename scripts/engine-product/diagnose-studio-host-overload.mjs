import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { observerAssertions } from './studio-observer-async-io.mjs';
import { hashFile } from '../engine/evidence.ts';
import { reconstructLifecycleRecords } from '../engine/lifecycle-record-writes.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const candidatePath = resolve(process.argv[2]), buildPath = resolve(process.argv[3]), preflightPath = resolve(process.argv[4]);
const candidate = read(candidatePath), build = read(buildPath), preflight = read(preflightPath);
assert.equal(preflight.status, 'PASS'); assert.equal(preflight.scope, 'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY');
assert.equal(preflight.cases.length, 1); assert.equal(preflight.cases[0].status, 'PASS');
for (const k of ['failures', 'skips', 'changedInputs']) assert.deepEqual(preflight[k], []);
const baseline = resolve('artifacts/engine-product/N08/studio-startup-memory-matrix-375g62l4'), failed = join(baseline, 'repetition-3');
const matrix = read(join(baseline, 'result.json'));
assert.equal(matrix.status, 'INCOMPLETE_OR_FAILED'); assert.equal(matrix.windows.length, 3);
assert.equal(read(join(failed, 'failure-runtime.json')).hostScheduleOverload.initialDebtNs, 211524648);
const hashes = { ...candidate.sources, ...candidate.binaries, ...candidate.fixture, ...build.hashes, ...matrix.hashes, ...preflight.hashes, ...preflight.artifactHashes, [preflightPath]: hashFile(preflightPath), [build.executable]: build.binarySha256 };
for (const [p, h] of Object.entries(hashes)) assert.equal(hashFile(p), h, p);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-host-attribution-'));
const root = join(out, 'project'); cpSync(candidate.root, root, { recursive: true, errorOnExist: true, force: false });
const originalPath = join(failed, 'probe.mjs'), original = readFileSync(originalPath, 'utf8'), helper = resolve('scripts/engine-product/studio-host-attribution.mjs');
let source = original; const edits = [];
function change(before, after) { assert.equal(source.split(before).length, 2, before); source = source.replace(before, () => after); edits.push({ before, after }); }
change(JSON.stringify(join(failed, 'startup-policy.json')), JSON.stringify(join(out, 'startup-policy.json')));
change(source.split('\n').find(l => l.startsWith('const out=')), 'const out=' + JSON.stringify(out) + ',root=' + JSON.stringify(root) + ',appRoot=' + JSON.stringify(candidate.appRoot) + ';');
change("import {writeFileSync as writeStartup} from 'node:fs';", "import {writeFileSync as writeStartup} from 'node:fs';import {startStudioHostAttribution} from " + JSON.stringify(pathToFileURL(helper).href) + ';');
change('async function probe(){if(started)return;started=true;let failure;try{', 'async function probe(){if(started)return;started=true;const attribution=await startStudioHostAttribution(out);let failure;try{');
change('generation:s.generation,diagnostics:s.diagnostics', 'generation:s.generation,durationMs:s.durationMs,observedAt:performance.now(),timeOriginUnixMs:performance.timeOrigin,diagnostics:s.diagnostics');
change('win?.destroy();app.exit(failure?1:0);', 'await attribution.stop();win?.destroy();app.exit(failure?1:0);');
assert.deepEqual(observerAssertions(source), observerAssertions(original)); assert(source.includes('for(let cycle=0;cycle<39;cycle++){'));
let reverse = source; for (const e of [...edits].reverse()) { assert.equal(reverse.split(e.after).length, 2); reverse = reverse.replace(e.after, () => e.before); } assert.equal(reverse, original);
const entry = join(out, 'probe.mjs'), method = join(out, 'method.json'); writeFileSync(entry, source);
writeFileSync(method, JSON.stringify({ identity: 'studio-host-attribution-method/1', original: originalPath, originalSha256: hashFile(originalPath), edits, assertions: observerAssertions(original).length, cycles: 39, qualification: 'NOT_RUN' }, null, 2));
for (const p of [process.argv[1], candidatePath, buildPath, originalPath, entry, method, helper, join(baseline, 'result.json'), join(failed, 'failure-runtime.json'),
  'scripts/engine-product/studio-observer-async-io.mjs', 'scripts/engine-product/studio-observer-async-writer.mjs', 'docs/development/contracts/N08-STUDIO-OVERLOAD-ATTRIBUTION.md']) hashes[resolve(p)] = hashFile(p);
writeFileSync(join(out, 'prepared.json'), JSON.stringify({ identity: 'studio-host-attribution/1', hashes, qualification: 'NOT_RUN' }, null, 2));
const checked = spawnSync(candidate.node, ['--check', entry], { encoding: 'utf8', windowsHide: true }); assert.equal(checked.status, 0, checked.stderr);
const env = { ...process.env, NODE_OPTIONS: '', AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'compute') }; delete env.ELECTRON_RUN_AS_NODE;
for (const k of Object.keys(env)) if (k.startsWith('AIGAME_STUDIO_') && k.includes('GATE')) delete env[k];
console.log(JSON.stringify({ output: out, status: 'DIAGNOSTIC_STARTED', cycles: 39, numericQualification: 'NOT_RUN' }));
const child = spawn(build.executable, ['--development', candidate.electron, entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let stdout = '', stderr = '', timedOut = false, handshakeSent = false;
child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
const handshake = setInterval(() => { if (!handshakeSent && existsSync(join(out, 'workbench-result.json'))) {
  writeFileSync(join(out, 'observer-stopped.json'), JSON.stringify({ diagnosticOnly: true, numericObserver: 'NOT_RUN' })); handshakeSent = true;
} }, 100);
const timer = setTimeout(() => { timedOut = true; spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); }, 1200000);
const exit = await new Promise((yes, no) => { child.once('close', yes); child.once('error', no); }).finally(() => { clearInterval(handshake); clearTimeout(timer); });
writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, timedOut, stdout, stderr }, null, 2));
const workload = existsSync(join(out, 'workbench-result.json')) ? read(join(out, 'workbench-result.json')) : null;
const profile = existsSync(join(out, 'host-attribution.json')) ? read(join(out, 'host-attribution.json')) : null;
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h).map(([p]) => p);
let reconstructed, reconstructionFailure;
try { reconstructed = reconstructLifecycleRecords(out); } catch (e) { reconstructionFailure = String(e.stack ?? e); }
const startup = existsSync(join(out, 'startup-policy.json')) ? read(join(out, 'startup-policy.json')) : null;
const valid = !timedOut && ['PASS', 'FAIL'].includes(workload?.status) && exit === (workload.status === 'PASS' ? 0 : 1)
  && startup?.parent === child.pid && startup.flags === '--max-semi-space-size=4'
  && reconstructed?.cycles === workload.cycles && (workload.status !== 'PASS' || workload.cycles === 39)
  && profile?.status === 'COLLECTED_DIAGNOSTIC' && profile.samples > 0 && !changedInputs.length && !reconstructionFailure;
const artifactHashes = Object.fromEntries(readdirSync(out, { withFileTypes: true }).filter(e => e.isFile()).map(e => [join(out, e.name), hashFile(join(out, e.name))]));
const result = { identity: 'studio-host-overload-attribution/1', status: valid ? 'COLLECTED_DIAGNOSTIC' : 'INCOMPLETE', qualification: 'NOT_RUN', formalAdmission: false,
  baseline: join(baseline, 'result.json'), exit, timedOut, workloadStatus: workload?.status, completedCycles: workload?.cycles, workloadFailure: workload?.failure,
  profile: join(out, 'host-attribution.json'), startup, reconstructed, reconstructionFailure, changedInputs, hashes, artifactHashes };
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ result: join(out, 'result.json'), status: result.status, workloadStatus: result.workloadStatus, completedCycles: result.completedCycles }));
if (!valid) process.exitCode = 1;
