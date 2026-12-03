import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { hashFile, readJson, runEngineGate } from '../engine/evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';

const preparedPath = resolve(process.argv[2]), out = resolve(process.argv[3]), prepared = readJson(preparedPath);
for (const [p, h] of Object.entries(prepared.sources)) assert.equal(hashFile(p), h, p);
const profile = readJson(prepared.profile), seed = readJson(profile.fixture).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const root = join(out, 'project'), nativeEvents = join(out, 'native.jsonl'), trigger = join(out, 'fault-trigger');
cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'tests'), { recursive: true });
writeFileSync(join(root, 'tests/active.test.json'), JSON.stringify({ version: 'native-project-test/1', ticks: profile.ticks, seed: 1701, inputs: [], assertions: [{ id: 'assert:root', tick: profile.ticks, target: { objectId: 'fixture:root' }, operator: 'exists' }] }));
const eventPath = join(out, 'process-events.jsonl'); writeFileSync(eventPath, '');
const event = value => appendFileSync(eventPath, JSON.stringify({ ...value, unixMs: Date.now() }) + '\n');
const observer = join(out, 'observer.mjs');
writeFileSync(observer, `import ${JSON.stringify(pathToFileURL(resolve('scripts/engine/r17-active-native-observer.mjs')).href)};
import {workerData} from 'node:worker_threads'; import {existsSync} from 'node:fs';
if(workerData==='engine-mcp-isolate/1')setInterval(()=>{if(existsSync(process.env.N08_WORKER_FAILURE_TRIGGER))throw Error('N08_ACTIVE_WORKER_FAILURE');},10).unref();
`);
const commands = createInterface({ input: process.stdin }); let run, stop;
const running = new Promise(r => { run = r; }), stopping = new Promise(r => { stop = r; });
commands.on('line', line => { const c = JSON.parse(line); if (c.command === 'run') run(); if (c.command === 'stop') stop(); });
console.log(JSON.stringify({ phase: 'observer-actor-ready' })); await running;
const result = await runEngineGate('N08', 'engine-mcp-isolate-capacity/1', 'mcp-isolate-worker-failure', 'ACTUAL_WORKER_FAILURE_WITH_ACTIVE_NATIVE_CHILD', [{ id: profile.cases[0], async run() {
  const before = workspaceFingerprint(root), beforeUnixMs = Date.now();
  const child = spawn(process.execPath, ['--import', pathToFileURL(observer).href, prepared.entry, '--project', root], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...prepared.env,
      NODE_OPTIONS: '', NODE_PATH: '', R17_ACTIVE_OBSERVER: nativeEvents, N08_WORKER_FAILURE_TRIGGER: trigger,
      AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '' },
  });
  event({ kind: 'mcp-spawn', label: profile.cases[0], pid: child.pid, beforeUnixMs, afterUnixMs: Date.now() });
  const replies = []; let stderr = '', forced = false;
  const lines = createInterface({ input: child.stdout }); lines.on('line', line => replies.push(JSON.parse(line)));
  child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', () => {});
  const closed = new Promise(done => child.once('close', (code, signal) => { event({ kind: 'mcp-exit', label: profile.cases[0], pid: child.pid, code, signal }); done({ code, signal }); }));
  const timer = setTimeout(() => { forced = true; child.kill(); }, profile.limits.caseMs);
  const events = () => existsSync(nativeEvents) ? readFileSync(nativeEvents, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)) : [];
  try {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'test.run', arguments: { path: 'tests/active.test.json' } } }) + '\n');
    const deadline = Date.now() + profile.limits.startMs;
    while (!events().some(e => e.event === 'advance' && e.expectedTick >= 1)) {
      assert(Date.now() < deadline, 'No actual native advance'); assert.equal(child.exitCode, null, stderr); assert.deepEqual(replies, []);
      await new Promise(r => setTimeout(r, 10));
    }
    await new Promise(r => setTimeout(r, 300)); assert.deepEqual(replies, []);
    const beforeTrigger = events(), nativePid = beforeTrigger.find(e => e.event === 'native-spawn').pid;
    assert(!beforeTrigger.some(e => e.event === 'native-close'));
    event({ kind: 'active-trigger', label: profile.cases[0], nativePid }); writeFileSync(trigger, 'uncaught worker failure');
    // Keep stdin open. The actual request Worker throws while the native test
    // is active; OS retirement is judged independently by the 100ms collector.
    const exit = await closed;
    const reports = existsSync(join(root, '.aigame/local/test-results')) ? readdirSync(join(root, '.aigame/local/test-results')) : [];
    const observation = { ...exit, forced, stderr, nativePid, beforeTrigger, afterFailure: events(), replies, reports, sourceUnchanged: workspaceFingerprint(root) === before, nativeCloseCallbackRequired: false, osRetirement: 'EXTERNAL_COLLECTOR', partialOperationRollback: 'NOT_CLAIMED' };
    writeFileSync(join(out, 'observation.json'), JSON.stringify(observation, null, 2));
    assert.equal(forced, false); assert.equal(exit.code, 1); assert.equal(exit.signal, null); assert.deepEqual(replies, []); assert.deepEqual(reports, []); assert(observation.sourceUnchanged);
    assert.deepEqual(stderr.trim().split(/\r?\n/).map(line => JSON.parse(line)), [{ code: 'MCP_CONTROL_ISOLATE_FAILED', operationStatus: 'MAY_HAVE_COMPLETED', retry: 'RECONCILE_FIRST', message: 'N08_ACTIVE_WORKER_FAILURE' }]);
    assert.equal(events().filter(e => e.event === 'native-spawn').length, 1, 'No automatic replay/restart');
    return observation;
  } finally { clearTimeout(timer); lines.close(); if (child.exitCode === null) { child.kill(); await closed; } }
} }], [process.argv[1], preparedPath, prepared.profile, observer, profile.fixture, ...Object.keys(prepared.sources), ...Object.keys(seed.sourceHashes).map(p => join(root, p)), join(root, 'tests/active.test.json')], () => [nativeEvents, eventPath, join(out, 'observation.json')]);
console.log(JSON.stringify({ phase: 'observer-actor-done', exitCode: result.report.status === 'PASS' ? 0 : 1, receipt: join(result.output, 'result.json') }));
await stopping; commands.close();
