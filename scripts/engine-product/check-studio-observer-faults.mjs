import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';

const preparedPath = resolve(process.argv[2]), out = resolve(process.argv[3]), read = p => JSON.parse(readFileSync(p, 'utf8'));
const prepared = read(preparedPath), profile = read(prepared.profile);
for (const [p, h] of Object.entries(prepared.sources)) assert.equal(hashFile(p), h, p);
const candidate = read(prepared.candidate), eventsPath = join(out, 'process-events.jsonl'); writeFileSync(eventsPath, '');
const inputs = [process.argv[1], preparedPath, prepared.profile, ...Object.keys(prepared.sources)], artifacts = [eventsPath], jobs = [];
for (const kind of profile.cases) {
  const directory = join(out, kind); mkdirSync(directory);
  const setup = spawnSync(process.execPath, ['scripts/engine-product/prepare-studio-isolated-observer.mjs', prepared.candidate, directory, '--diagnostic-three'], { encoding: 'utf8', windowsHide: true });
  assert.equal(setup.status, 0, setup.stderr);
  const workerPath = join(directory, 'worker.mjs'), before = readFileSync(workerPath, 'utf8');
  writeFileSync(join(directory, 'worker-before.mjs'), before); let source = before; const changes = [];
  function change(a, b) { assert.equal(source.split(a).length, 2); source = source.replace(a, () => b); changes.push({ before: a, after: b }); }
  if (kind === 'cdp-close-with-active-session') {
    const clientPath = resolve('scripts/engine-product/studio-observer-isolate-client.mjs'), client = readFileSync(clientPath, 'utf8');
    const anchor = 'const socket = new WebSocket(workerData.rendererUrl);'; assert.equal(client.split(anchor).length, 2);
    const copy = join(directory, 'fault-client.mjs');
    writeFileSync(copy, client.replace(anchor, anchor + '\nglobalThis.__closeObserverTransport=()=>socket.close();'));
    change(pathToFileURL(clientPath).href, pathToFileURL(copy).href); inputs.push(copy);
  }
  const anchor = "await wait('window.cycleAudio().liveCursors===32');";
  const trigger = kind === 'worker-error-with-active-session'
    ? "setImmediate(()=>{throw Error('N08_OBSERVER_ACTIVE_WORKER_FAILURE');});await new Promise(()=>{});"
    : 'globalThis.__closeObserverTransport();await new Promise(r=>setTimeout(r,100));';
  change(anchor, anchor + "write('fault-active',{kind:" + JSON.stringify(kind) + ",audio:await js('window.cycleAudio()'),runtime:await js('window.lifecycleRuntime'),tree:await tree('fault-active')});await new Promise(r=>setTimeout(r,1000));write('fault-trigger',{kind:" + JSON.stringify(kind) + '});' + trigger);
  let reverse = source; for (const edit of [...changes].reverse()) reverse = reverse.replace(edit.after, () => edit.before); assert.equal(reverse, before);
  writeFileSync(workerPath, source);
  const specialization = join(directory, 'fault-specialization.json');
  writeFileSync(specialization, JSON.stringify({ kind, originalSha256: hashFile(join(directory, 'worker-before.mjs')), candidateSha256: hashFile(workerPath), changes, productChanged: false }, null, 2));
  const method = read(join(directory, 'specialization.json')); jobs.push({ kind, directory, method });
  inputs.push(workerPath, join(directory, 'job.json'), method.entry, specialization, join(directory, 'worker-before.mjs'));
}
const commands = createInterface({ input: process.stdin }); let run, stop;
const running = new Promise(r => { run = r; }), stopping = new Promise(r => { stop = r; });
commands.on('line', line => { const c = JSON.parse(line); if (c.command === 'run') run(); if (c.command === 'stop') stop(); });
console.log(JSON.stringify({ phase: 'observer-actor-ready' })); await running;
const gate = await runEngineGate('N08', 'engine-product-development/1', 'studio-observer-faults', 'DIAGNOSTIC_FAILURE_RETIREMENT', jobs.map(({ kind, directory, method }) => ({
  id: kind, async run() {
    const beforeFingerprint = workspaceFingerprint(method.root);
    const env = { ...process.env, NODE_OPTIONS: '', AIGAME_COMPUTE_SERVICE_DIRECTORY: join(directory, 'compute') }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const beforeUnixMs = Date.now(), child = spawn(candidate.electron, [method.entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    appendFileSync(eventsPath, JSON.stringify({ kind: 'studio-spawn', label: kind, pid: child.pid, beforeUnixMs, afterUnixMs: Date.now() }) + '\n');
    let stdout = '', stderr = '', forced = false;
    child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => { forced = true; child.kill(); }, 45000);
    const exit = await new Promise((yes, no) => { child.once('close', (code, signal) => yes({ code, signal })); child.once('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(directory, 'process.json'), JSON.stringify({ ...exit, forced, stdout, stderr }, null, 2));
    for (const e of readdirSync(directory, { withFileTypes: true })) if (e.isFile()) artifacts.push(join(directory, e.name));
    assert(!forced); assert.equal(exit.code, 1); assert.equal(exit.signal, null);
    const active = read(join(directory, 'fault-active.json')), trigger = read(join(directory, 'fault-trigger.json'));
    assert.equal(active.kind, kind); assert.equal(trigger.kind, kind); assert.equal(active.audio.liveCursors, 32); assert(active.runtime.tick >= 1);
    const native = active.tree.processes.filter(p => /^(game-runtime|ui-runtime-v2)[.]exe$/u.test(p.name));
    assert(native.length >= 2); assert.deepEqual([...new Set(native.map(p => p.name))].sort((a, b) => a.localeCompare(b)), ['game-runtime.exe', 'ui-runtime-v2.exe']);
    assert.equal(workspaceFingerprint(method.root), beforeFingerprint);
    const result = read(join(directory, 'workbench-result.json')); assert.equal(result.status, 'FAIL'); assert.equal(result.cycles, 0);
    if (kind === 'worker-error-with-active-session') {
      const failure = read(join(directory, 'observer-failure.json')); assert.equal(failure.code, 'OBSERVER_ISOLATE_FAILED'); assert.match(failure.message, /N08_OBSERVER_ACTIVE_WORKER_FAILURE/u);
    } else {
      assert(!existsSync(join(directory, 'observer-failure.json'))); assert.match(result.failure, /OBSERVER_CDP_NOT_OPEN|OBSERVER_CDP_CLOSED/u);
    }
    return { active: join(directory, 'fault-active.json'), nativePids: native.map(p => p.pid), rootPid: child.pid, forced,
      exit, sourceUnchanged: true, osRetirement: 'EXTERNAL_100MS_COLLECTOR', replay: false };
  },
})), inputs, () => artifacts);
console.log(JSON.stringify({ phase: 'observer-actor-done', exitCode: gate.report.status === 'PASS' ? 0 : 1, receipt: join(gate.output, 'result.json') }));
await stopping; commands.close();
